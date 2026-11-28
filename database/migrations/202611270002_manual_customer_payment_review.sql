alter table public.organizations
  add column if not exists telebirr_account_name text,
  add column if not exists telebirr_account_number text,
  add column if not exists cbe_birr_account_name text,
  add column if not exists cbe_birr_account_number text;

alter table public.customer_orders
  add column if not exists payment_status text not null default 'awaiting_collection',
  add column if not exists payment_reference text,
  add column if not exists payment_reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists payment_reviewed_at timestamptz;

update public.customer_orders
set payment_status = case
  when status = 'completed' then 'paid'
  when payment_method in ('telebirr', 'cbe') then 'awaiting_reference'
  else 'awaiting_collection'
end;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.organizations'::regclass
      and conname = 'organizations_payment_account_lengths_check'
  ) then
    alter table public.organizations
      add constraint organizations_payment_account_lengths_check check (
        (telebirr_account_name is null or length(trim(telebirr_account_name)) between 1 and 120)
        and (telebirr_account_number is null or length(trim(telebirr_account_number)) between 3 and 80)
        and (cbe_birr_account_name is null or length(trim(cbe_birr_account_name)) between 1 and 120)
        and (cbe_birr_account_number is null or length(trim(cbe_birr_account_number)) between 3 and 80)
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.customer_orders'::regclass
      and conname = 'customer_orders_payment_status_check'
  ) then
    alter table public.customer_orders
      add constraint customer_orders_payment_status_check
      check (payment_status in (
        'awaiting_collection',
        'awaiting_reference',
        'reference_submitted',
        'verified',
        'rejected',
        'paid',
        'refund_required'
      ));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.customer_orders'::regclass
      and conname = 'customer_orders_payment_reference_length_check'
  ) then
    alter table public.customer_orders
      add constraint customer_orders_payment_reference_length_check
      check (payment_reference is null or length(trim(payment_reference)) between 4 and 120);
  end if;
end;
$$;

create unique index if not exists customer_orders_payment_reference_uidx
  on public.customer_orders (
    organization_id,
    payment_method,
    lower(trim(payment_reference))
  )
  where payment_reference is not null;

create or replace function public.guard_customer_order_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_number text;
begin
  if tg_op = 'INSERT' then
    if new.payment_method = 'telebirr' then
      select o.telebirr_account_number
      into account_number
      from public.organizations o
      where o.id = new.organization_id;
      if nullif(trim(account_number), '') is null then
        raise exception 'Telebirr receiving details are not configured for this store.'
          using errcode = '22023';
      end if;
      new.payment_status := 'awaiting_reference';
    elsif new.payment_method = 'cbe' then
      select o.cbe_birr_account_number
      into account_number
      from public.organizations o
      where o.id = new.organization_id;
      if nullif(trim(account_number), '') is null then
        raise exception 'CBE Birr receiving details are not configured for this store.'
          using errcode = '22023';
      end if;
      new.payment_status := 'awaiting_reference';
    else
      new.payment_status := 'awaiting_collection';
    end if;
    return new;
  end if;

  if new.payment_status is distinct from old.payment_status
    and not (
      (
        old.payment_status in ('awaiting_reference', 'rejected')
        and new.payment_status = 'reference_submitted'
        and new.payment_reference is not null
        and new.status in ('confirmed', 'ready')
      )
      or (
        old.payment_status = 'reference_submitted'
        and new.payment_status in ('verified', 'rejected')
        and new.payment_reviewed_by is not null
        and new.payment_reviewed_at is not null
      )
      or (
        old.payment_status in ('awaiting_collection', 'verified')
        and new.payment_status = 'paid'
        and new.status = 'completed'
      )
      or (
        old.payment_status in ('reference_submitted', 'verified')
        and new.payment_status = 'refund_required'
        and new.status = 'cancelled'
      )
    ) then
    raise exception 'Invalid customer order payment status transition.'
      using errcode = '22023';
  end if;

  if new.status = 'completed' and old.status <> 'completed' then
    if old.payment_method in ('telebirr', 'cbe') then
      if old.payment_status <> 'verified' then
        raise exception 'Verify the Telebirr or CBE Birr payment before completing this order.'
          using errcode = '42501';
      end if;
      if new.payment_method is distinct from old.payment_method then
        raise exception 'The recorded payment method must match the verified transfer.'
          using errcode = '22023';
      end if;
    elsif new.payment_method not in ('cash', 'card', 'mobile') then
      raise exception 'Choose cash, card, or mobile money for payment at collection.'
        using errcode = '22023';
    end if;
    new.payment_status := 'paid';
  elsif new.status = 'cancelled'
    and old.payment_method in ('telebirr', 'cbe')
    and old.payment_status in ('reference_submitted', 'verified') then
    new.payment_status := 'refund_required';
  end if;

  return new;
end;
$$;

drop trigger if exists customer_order_payment_guard on public.customer_orders;
create trigger customer_order_payment_guard
  before insert or update on public.customer_orders
  for each row execute procedure public.guard_customer_order_payment();

create or replace function public.submit_customer_order_payment_reference(
  p_order_id uuid,
  p_reference text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  customer_id uuid;
  order_row public.customer_orders%rowtype;
  normalized_reference text;
begin
  normalized_reference := nullif(trim(p_reference), '');
  if normalized_reference is null
    or length(normalized_reference) < 4
    or length(normalized_reference) > 120 then
    raise exception 'Enter a payment reference between 4 and 120 characters.'
      using errcode = '22023';
  end if;

  select c.id
  into customer_id
  from public.customers c
  where c.auth_user_id = (select auth.uid());
  if customer_id is null then
    raise exception 'Customer account not found.' using errcode = '42501';
  end if;

  select *
  into order_row
  from public.customer_orders o
  where o.id = p_order_id
    and o.customer_id = customer_id
  for update;
  if order_row.id is null then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  if order_row.status not in ('confirmed', 'ready') then
    raise exception 'Wait for the branch to confirm your order before submitting payment.'
      using errcode = '22023';
  end if;
  if order_row.payment_method not in ('telebirr', 'cbe') then
    raise exception 'This order does not use a bank transfer.'
      using errcode = '22023';
  end if;
  if order_row.payment_status not in ('awaiting_reference', 'rejected') then
    raise exception 'This order is not accepting a payment reference.'
      using errcode = '22023';
  end if;
  if order_row.payment_reference is not null
    and lower(trim(order_row.payment_reference)) = lower(normalized_reference) then
    raise exception 'Submit a new transaction reference.'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.customer_orders o
    where o.organization_id = order_row.organization_id
      and o.payment_method = order_row.payment_method
      and lower(trim(o.payment_reference)) = lower(normalized_reference)
      and o.id <> order_row.id
  ) then
    raise exception 'That payment reference has already been used for another order.'
      using errcode = '23505';
  end if;

  update public.customer_orders
  set payment_reference = normalized_reference,
      payment_status = 'reference_submitted',
      payment_reviewed_by = null,
      payment_reviewed_at = null,
      updated_at = now()
  where id = order_row.id;
  return order_row.id;
end;
$$;

create or replace function public.review_customer_order_payment(
  p_order_id uuid,
  p_approved boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  order_row public.customer_orders%rowtype;
begin
  if p_approved is null then
    raise exception 'Choose whether to approve or reject the payment reference.'
      using errcode = '22023';
  end if;

  select *
  into actor
  from public.profiles p
  where p.id = (select auth.uid());
  if actor.id is null
    or actor.role not in ('admin', 'manager', 'cashier') then
    raise exception 'You do not have permission to review customer payments.'
      using errcode = '42501';
  end if;

  select *
  into order_row
  from public.customer_orders o
  where o.id = p_order_id
    and o.organization_id = actor.organization_id
  for update;
  if order_row.id is null
    or not public.can_access_branch(order_row.branch_id) then
    raise exception 'You do not have access to this branch order.'
      using errcode = '42501';
  end if;
  if order_row.status in ('cancelled', 'completed')
    or order_row.payment_method not in ('telebirr', 'cbe')
    or order_row.payment_status <> 'reference_submitted'
    or order_row.payment_reference is null then
    raise exception 'This order has no payment reference awaiting review.'
      using errcode = '22023';
  end if;

  update public.customer_orders
  set payment_status = case when p_approved then 'verified' else 'rejected' end,
      payment_reviewed_by = actor.id,
      payment_reviewed_at = now(),
      updated_at = now()
  where id = order_row.id;
  return order_row.id;
end;
$$;

revoke all on function public.submit_customer_order_payment_reference(uuid, text) from public;
revoke all on function public.review_customer_order_payment(uuid, boolean) from public;
grant execute on function public.submit_customer_order_payment_reference(uuid, text) to authenticated;
grant execute on function public.review_customer_order_payment(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
