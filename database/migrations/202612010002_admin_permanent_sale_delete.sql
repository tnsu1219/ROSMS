create or replace function public.delete_sale_permanently(p_sale_id uuid)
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
    raise exception 'Only an administrator can permanently delete sales' using errcode = '42501';
  end if;

  select * into sale_row
  from public.sales
  where id = p_sale_id
    and organization_id = actor.organization_id
  for update;

  if not found then
    raise exception 'Sale not found in this organization' using errcode = 'P0002';
  end if;
  if sale_row.status not in ('completed', 'voided') then
    raise exception 'Only completed or voided sales can be permanently deleted' using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.sale_items
    where sale_id = sale_row.id
      and organization_id = actor.organization_id
  ) then
    raise exception 'Sale has no recorded items and cannot be permanently deleted' using errcode = '22023';
  end if;

  if sale_row.status = 'completed' then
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
        raise exception 'Inventory record is missing for a sold product; sale was not deleted'
          using errcode = 'P0001';
      end if;

      insert into public.stock_movements (
        organization_id, branch_id, product_id, actor_id, movement_type, quantity_delta, reference_id
      ) values (
        actor.organization_id, sale_row.branch_id, sale_item.product_id, actor.id,
        'adjustment', sale_item.quantity, sale_row.id
      );
    end loop;
  end if;

  update public.customer_orders
  set status = 'cancelled',
      payment_status = 'refund_required',
      updated_at = now()
  where organization_id = actor.organization_id
    and sales_id = sale_row.id
    and status = 'completed';

  delete from public.sales
  where id = sale_row.id
    and organization_id = actor.organization_id;

  return sale_row.id;
end;
$$;

revoke all on function public.delete_sale_permanently(uuid) from public, anon;
grant execute on function public.delete_sale_permanently(uuid) to authenticated;

notify pgrst, 'reload schema';
