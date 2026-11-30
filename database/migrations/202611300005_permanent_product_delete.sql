create or replace function public.delete_product_permanently(p_product_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  product_row public.products%rowtype;
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can permanently delete products' using errcode = '42501';
  end if;

  select * into product_row
  from public.products
  where id = p_product_id
    and organization_id = actor.organization_id
  for update;

  if not found then
    raise exception 'Product not found in this organization' using errcode = 'P0002';
  end if;

  if exists (
    select 1
    from public.inventory
    where organization_id = actor.organization_id
      and product_id = p_product_id
      and quantity > 0
  ) or exists (
    select 1 from public.sale_items where product_id = p_product_id
  ) or exists (
    select 1 from public.customer_order_items where product_id = p_product_id
  ) or exists (
    select 1
    from public.stock_movements
    where organization_id = actor.organization_id
      and product_id = p_product_id
  ) or exists (
    select 1
    from public.inventory_transfer_items
    where organization_id = actor.organization_id
      and product_id = p_product_id
  ) or exists (
    select 1
    from public.product_serials
    where organization_id = actor.organization_id
      and product_id = p_product_id
  ) then
    raise exception 'Product has stock or historical records and cannot be permanently deleted; archive it instead'
      using errcode = 'P0001';
  end if;

  delete from public.products
  where id = product_row.id
    and organization_id = actor.organization_id;

  return product_row.image_path;
end;
$$;

revoke all on function public.delete_product_permanently(uuid) from public, anon;
grant execute on function public.delete_product_permanently(uuid) to authenticated;

notify pgrst, 'reload schema';
