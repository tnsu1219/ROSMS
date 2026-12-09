alter table public.customer_orders
  add column if not exists payment_proof_path text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.customer_orders'::regclass
      and conname = 'customer_orders_payment_proof_path_check'
  ) then
    alter table public.customer_orders
      add constraint customer_orders_payment_proof_path_check
      check (
        payment_proof_path is null
        or payment_proof_path ~ (
          '^' || organization_id::text || '/' || customer_id::text || '/' || id::text
          || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
        )
      );
  end if;
end;
$$;

insert into storage.buckets (
  id, name, public, file_size_limit, allowed_mime_types
)
values (
  'customer-payment-proofs',
  'customer-payment-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_access_customer_order_payment_proof(
  p_object_name text,
  p_action text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.customer_orders o
    left join public.customers c on c.id = o.customer_id
    left join public.profiles p on p.id = (select auth.uid())
    where o.organization_id::text = (storage.foldername(p_object_name))[1]
      and o.customer_id::text = (storage.foldername(p_object_name))[2]
      and o.id::text = (storage.foldername(p_object_name))[3]
      and case p_action
        when 'upload' then
          c.auth_user_id = (select auth.uid())
          and o.payment_method in ('telebirr', 'cbe')
          and o.status in ('confirmed', 'ready')
          and o.payment_status in ('awaiting_reference', 'rejected')
        when 'read' then
          o.payment_proof_path = p_object_name
          and (
            c.auth_user_id = (select auth.uid())
            or (
              p.organization_id = o.organization_id
              and p.role in ('admin', 'manager', 'cashier')
              and (select public.can_access_branch(o.branch_id))
            )
          )
        when 'delete' then
          c.auth_user_id = (select auth.uid())
          and o.payment_proof_path is distinct from p_object_name
        else false
      end
  );
$$;

revoke all on function public.can_access_customer_order_payment_proof(text, text) from public, anon;
grant execute on function public.can_access_customer_order_payment_proof(text, text) to authenticated;

drop policy if exists "Customers upload their order payment proofs" on storage.objects;
create policy "Customers upload their order payment proofs"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'customer-payment-proofs'
    and array_length(storage.foldername(name), 1) = 3
    and public.can_access_customer_order_payment_proof(name, 'upload')
    and name ~ (
      '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}/'
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    )
  );

drop policy if exists "Customers and branch staff read payment proofs" on storage.objects;
create policy "Customers and branch staff read payment proofs"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'customer-payment-proofs'
    and public.can_access_customer_order_payment_proof(name, 'read')
  );

drop policy if exists "Customers delete replaced payment proofs" on storage.objects;
create policy "Customers delete replaced payment proofs"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'customer-payment-proofs'
    and public.can_access_customer_order_payment_proof(name, 'delete')
  );

drop function if exists public.submit_customer_order_payment_reference(uuid, text);

create or replace function public.submit_customer_order_payment_reference(
  p_order_id uuid,
  p_reference text,
  p_proof_path text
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
  expected_path_prefix text;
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

  expected_path_prefix := order_row.organization_id::text || '/'
    || order_row.customer_id::text || '/' || order_row.id::text || '/';
  if p_proof_path is null
    or p_proof_path !~ (
      '^' || expected_path_prefix
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    )
    or not exists (
      select 1
      from storage.objects so
      where so.bucket_id = 'customer-payment-proofs'
        and so.name = p_proof_path
    ) then
    raise exception 'Upload a valid payment screenshot for this order.'
      using errcode = '22023';
  end if;

  update public.customer_orders
  set payment_reference = normalized_reference,
      payment_proof_path = p_proof_path,
      payment_status = 'reference_submitted',
      payment_reviewed_by = null,
      payment_reviewed_at = null,
      updated_at = now()
  where id = order_row.id;
  return order_row.id;
end;
$$;

revoke all on function public.submit_customer_order_payment_reference(uuid, text, text) from public, anon;
grant execute on function public.submit_customer_order_payment_reference(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
