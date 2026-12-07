create or replace function public.list_branch_inventory()
returns table (
  branch_id uuid,
  branch_name text,
  product_id uuid,
  quantity integer,
  reorder_level integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null
      or actor.role not in ('admin', 'manager', 'cashier', 'inventory_officer') then
    raise exception 'You do not have permission to view branch inventory'
      using errcode = '42501';
  end if;

  return query
  select
    branch.id,
    branch.name,
    product.id,
    coalesce(inventory.quantity, 0),
    coalesce(inventory.reorder_level, 15)
  from public.branches as branch
  cross join public.products as product
  left join public.inventory as inventory
    on inventory.organization_id = actor.organization_id
    and inventory.branch_id = branch.id
    and inventory.product_id = product.id
  where branch.organization_id = actor.organization_id
    and branch.active
    and product.organization_id = actor.organization_id
    and product.active
  order by branch.name, product.name, product.id;
end;
$$;

revoke all on function public.list_branch_inventory() from public, anon;
grant execute on function public.list_branch_inventory() to authenticated;

notify pgrst, 'reload schema';
