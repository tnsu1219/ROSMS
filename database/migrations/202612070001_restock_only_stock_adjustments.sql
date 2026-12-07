create or replace function public.adjust_stock(
  p_branch_id uuid,
  p_product_id uuid,
  p_quantity_delta integer,
  p_reorder_level integer default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  stock_row public.inventory%rowtype;
  new_quantity integer;
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null or actor.role not in ('admin', 'manager', 'inventory_officer') then
    raise exception 'You do not have permission to adjust stock'
      using errcode = '42501';
  end if;
  if not public.can_access_branch(p_branch_id) then
    raise exception 'You do not have permission to manage this branch'
      using errcode = '42501';
  end if;
  if p_quantity_delta is null or p_quantity_delta < 1
      or (p_reorder_level is not null and p_reorder_level < 0) then
    raise exception 'Manual stock adjustments can only add a positive quantity'
      using errcode = '22023';
  end if;

  select * into stock_row
  from public.inventory
  where organization_id = actor.organization_id
    and branch_id = p_branch_id
    and product_id = p_product_id
  for update;

  if stock_row.id is null then
    raise exception 'Inventory record not found'
      using errcode = 'P0002';
  end if;
  if stock_row.quantity::bigint + p_quantity_delta::bigint > 2147483647 then
    raise exception 'The resulting stock quantity exceeds the supported limit'
      using errcode = '22023';
  end if;

  new_quantity := stock_row.quantity + p_quantity_delta;

  update public.inventory
  set quantity = new_quantity,
      reorder_level = coalesce(p_reorder_level, reorder_level),
      updated_at = now()
  where id = stock_row.id;

  insert into public.stock_movements (
    organization_id, branch_id, product_id, actor_id, movement_type, quantity_delta
  ) values (
    actor.organization_id, p_branch_id, p_product_id, actor.id, 'restock', p_quantity_delta
  );

  return new_quantity;
end;
$$;

revoke all on function public.adjust_stock(uuid, uuid, integer, integer)
  from public, anon;
grant execute on function public.adjust_stock(uuid, uuid, integer, integer)
  to authenticated;

drop policy if exists "admins and managers can add inventory" on public.inventory;
drop policy if exists "admins and managers can update inventory" on public.inventory;
revoke insert, update on table public.inventory from public, anon, authenticated;

notify pgrst, 'reload schema';
