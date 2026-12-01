create or replace function public.list_public_customer_storefront(
  p_organization_id uuid
)
returns table (
  organization_id uuid,
  organization_name text,
  currency text,
  branch_id uuid,
  branch_name text,
  product_id uuid,
  product_name text,
  category text,
  price numeric,
  brand text,
  model text,
  color text,
  storage_gb integer,
  image_path text,
  quantity integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.id,
    o.name,
    o.currency,
    b.id,
    b.name,
    p.id,
    p.name,
    p.category,
    p.price,
    p.brand,
    p.model,
    p.color,
    p.storage_gb,
    p.image_path,
    coalesce(i.quantity, 0)::integer
  from public.organizations o
  join public.branches b
    on b.organization_id = o.id
   and b.active
  left join public.products p
    on p.organization_id = o.id
   and p.active
  left join public.inventory i
    on i.organization_id = o.id
   and i.branch_id = b.id
   and i.product_id = p.id
  where o.id = p_organization_id
  order by b.name, p.name nulls first;
$$;

revoke all on function public.list_public_customer_storefront(uuid)
  from public, anon, authenticated;
grant execute on function public.list_public_customer_storefront(uuid)
  to anon, authenticated;

notify pgrst, 'reload schema';
