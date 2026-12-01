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
      or (
        old.payment_status = 'paid'
        and new.payment_status = 'refund_required'
        and new.status = 'cancelled'
        and (select public.current_user_role()) = 'admin'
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

create or replace function public.void_sale(p_sale_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  sale_row public.sales%rowtype;
  sale_item record;
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can void sales' using errcode = '42501';
  end if;

  select * into sale_row
  from public.sales
  where id = p_sale_id
    and organization_id = actor.organization_id
  for update;

  if not found then
    raise exception 'Sale not found in this organization' using errcode = 'P0002';
  end if;
  if sale_row.status <> 'completed' then
    raise exception 'Only completed sales can be voided' using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.sale_items
    where sale_id = sale_row.id
      and organization_id = actor.organization_id
  ) then
    raise exception 'Sale has no recorded items and cannot be voided' using errcode = '22023';
  end if;

  for sale_item in
    select product_id, sum(quantity)::integer as quantity
    from public.sale_items
    where sale_id = sale_row.id
      and organization_id = actor.organization_id
    group by product_id
    order by product_id
  loop
    update public.inventory
    set quantity = quantity + sale_item.quantity,
        updated_at = now()
    where organization_id = actor.organization_id
      and branch_id = sale_row.branch_id
      and product_id = sale_item.product_id;

    if not found then
      raise exception 'Inventory record is missing for a sold product; sale was not voided'
        using errcode = 'P0001';
    end if;

    insert into public.stock_movements (
      organization_id, branch_id, product_id, actor_id, movement_type, quantity_delta, reference_id
    ) values (
      actor.organization_id, sale_row.branch_id, sale_item.product_id, actor.id,
      'adjustment', sale_item.quantity, sale_row.id
    );
  end loop;

  update public.customer_orders
  set status = 'cancelled',
      payment_status = 'refund_required',
      updated_at = now()
  where organization_id = actor.organization_id
    and sales_id = sale_row.id
    and status = 'completed';

  update public.sales
  set status = 'voided'
  where id = sale_row.id
    and organization_id = actor.organization_id;

  return sale_row.id;
end;
$$;

revoke all on function public.void_sale(uuid) from public, anon;
grant execute on function public.void_sale(uuid) to authenticated;

notify pgrst, 'reload schema';
