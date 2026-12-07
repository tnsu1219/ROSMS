create or replace function public.create_product_with_branch_stock(
  p_branch_stocks jsonb,
  p_sku text,
  p_name text,
  p_category text,
  p_price numeric,
  p_cost numeric,
  p_reorder_level integer,
  p_brand text default null,
  p_model text default null,
  p_color text default null,
  p_storage_gb integer default null,
  p_image_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  new_product_id uuid;
  new_sku text;
  accessible_branch_count integer;
  submitted_branch_count integer;
begin
  select *
  into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null or actor.role not in ('admin', 'manager') then
    raise exception 'You do not have permission to add products'
      using errcode = '42501';
  end if;
  if p_branch_stocks is null or jsonb_typeof(p_branch_stocks) <> 'array' then
    raise exception 'Opening stock must be provided for each accessible branch'
      using errcode = '22023';
  end if;
  if p_reorder_level is null or p_reorder_level < 0 then
    raise exception 'Stock values cannot be negative'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_branch_stocks) as allocation(branch_id uuid, quantity integer)
    where allocation.branch_id is null
      or allocation.quantity is null
      or allocation.quantity < 0
  ) then
    raise exception 'Each branch opening quantity must be a whole number of zero or more'
      using errcode = '22023';
  end if;
  if exists (
    select allocation.branch_id
    from jsonb_to_recordset(p_branch_stocks) as allocation(branch_id uuid, quantity integer)
    group by allocation.branch_id
    having count(*) > 1
  ) then
    raise exception 'Opening stock can only be entered once per branch'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_branch_stocks) as allocation(branch_id uuid, quantity integer)
    left join public.branches b
      on b.id = allocation.branch_id
     and b.organization_id = actor.organization_id
     and b.active
    where b.id is null or not public.can_access_branch(allocation.branch_id)
  ) then
    raise exception 'You do not have permission to manage one or more selected branches'
      using errcode = '42501';
  end if;

  select count(*) into accessible_branch_count
  from public.branches b
  where b.organization_id = actor.organization_id
    and b.active
    and public.can_access_branch(b.id);

  select count(*) into submitted_branch_count
  from jsonb_to_recordset(p_branch_stocks) as allocation(branch_id uuid, quantity integer);

  if accessible_branch_count = 0 or submitted_branch_count <> accessible_branch_count then
    raise exception 'Opening stock must be entered for every accessible active branch'
      using errcode = '22023';
  end if;
  if p_price is null or p_price <= 0 or p_cost is null or p_cost < 0 then
    raise exception 'Selling price must be greater than zero and cost cannot be negative'
      using errcode = '22023';
  end if;
  if p_storage_gb is not null and p_storage_gb <= 0 then
    raise exception 'Storage must be greater than zero'
      using errcode = '22023';
  end if;
  if nullif(trim(p_name), '') is null or length(trim(p_name)) > 160 then
    raise exception 'Product name is required and must be no more than 160 characters'
      using errcode = '22023';
  end if;

  if p_image_path is not null then
    if p_image_path !~ (
      '^' || actor.organization_id::text
      || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    ) then
      raise exception 'The product image path is invalid for this organization'
        using errcode = '22023';
    end if;
    if not exists (
      select 1
      from storage.objects
      where bucket_id = 'rodas-product-images'
        and name = p_image_path
    ) then
      raise exception 'The uploaded product image could not be found'
        using errcode = 'P0002';
    end if;
  end if;

  new_sku := coalesce(
    nullif(trim(p_sku), ''),
    'AUTO-' || upper(replace(pg_catalog.gen_random_uuid()::text, '-', ''))
  );
  if length(new_sku) > 80 then
    raise exception 'SKU must be no more than 80 characters'
      using errcode = '22023';
  end if;

  insert into public.products (
    organization_id,
    sku,
    name,
    category,
    price,
    cost,
    created_by,
    brand,
    model,
    color,
    storage_gb,
    image_path
  )
  values (
    actor.organization_id,
    new_sku,
    trim(p_name),
    coalesce(nullif(trim(p_category), ''), 'General'),
    p_price,
    p_cost,
    actor.id,
    nullif(trim(p_brand), ''),
    nullif(trim(p_model), ''),
    nullif(trim(p_color), ''),
    p_storage_gb,
    p_image_path
  )
  returning id into new_product_id;

  insert into public.inventory (
    organization_id,
    branch_id,
    product_id,
    quantity,
    reorder_level
  )
  select
    b.organization_id,
    b.id,
    new_product_id,
    coalesce(allocation.quantity, 0),
    p_reorder_level
  from public.branches b
  left join jsonb_to_recordset(p_branch_stocks) as allocation(branch_id uuid, quantity integer)
    on allocation.branch_id = b.id
  where b.organization_id = actor.organization_id
    and b.active;

  insert into public.stock_movements (
    organization_id,
    branch_id,
    product_id,
    actor_id,
    movement_type,
    quantity_delta
  )
  select
    actor.organization_id,
    allocation.branch_id,
    new_product_id,
    actor.id,
    'restock',
    allocation.quantity
  from jsonb_to_recordset(p_branch_stocks) as allocation(branch_id uuid, quantity integer)
  where allocation.quantity > 0;

  return new_product_id;
end;
$$;

revoke all on function public.create_product_with_branch_stock(
  jsonb, text, text, text, numeric, numeric, integer, text, text, text, integer, text
) from public, anon;
grant execute on function public.create_product_with_branch_stock(
  jsonb, text, text, text, numeric, numeric, integer, text, text, text, integer, text
) to authenticated;

notify pgrst, 'reload schema';
