create or replace function public.create_sale_with_new_products(
  p_branch_id uuid,
  p_items jsonb,
  p_new_products jsonb,
  p_payment_method text,
  p_customer_name text default 'Walk-in customer',
  p_customer_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  item jsonb;
  item_name text;
  item_sku text;
  item_brand text;
  item_model text;
  item_color text;
  item_storage_gb integer;
  item_cost numeric(12, 2);
  item_unit_price numeric(12, 2);
  item_quantity integer;
  item_stock_on_hand integer;
  item_reorder_level integer;
  new_product_id uuid;
  merged_items jsonb;
  sale_id uuid;
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null or actor.role not in ('admin', 'manager', 'cashier')
    or not public.can_access_branch(p_branch_id) then
    raise exception 'You do not have permission to sell at this branch' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array'
    or jsonb_typeof(p_new_products) <> 'array'
    or jsonb_array_length(p_new_products) < 1
    or jsonb_array_length(p_new_products) > 50 then
    raise exception 'Add between 1 and 50 new products to the sale' using errcode = '22023';
  end if;

  merged_items := p_items;
  for item in select value from jsonb_array_elements(p_new_products)
  loop
    item_name := nullif(trim(item ->> 'name'), '');
    item_sku := nullif(trim(item ->> 'sku'), '');
    item_brand := nullif(trim(item ->> 'brand'), '');
    item_model := nullif(trim(item ->> 'model'), '');
    item_color := nullif(trim(item ->> 'color'), '');
    item_storage_gb := nullif(item ->> 'storage_gb', '')::integer;
    item_cost := (item ->> 'cost')::numeric;
    item_unit_price := (item ->> 'unit_price')::numeric;
    item_quantity := (item ->> 'quantity_sold')::integer;
    item_stock_on_hand := (item ->> 'quantity_on_hand')::integer;
    item_reorder_level := coalesce(nullif(item ->> 'reorder_level', '')::integer, 3);

    if item_name is null or length(item_name) > 160 then
      raise exception 'Product name is required and must be no more than 160 characters' using errcode = '22023';
    end if;
    if item_sku is not null and length(item_sku) > 80 then
      raise exception 'SKU must be no more than 80 characters' using errcode = '22023';
    end if;
    if item_brand is not null and length(item_brand) > 120 then
      raise exception 'Brand must be no more than 120 characters' using errcode = '22023';
    end if;
    if item_model is not null and length(item_model) > 120 then
      raise exception 'Model must be no more than 120 characters' using errcode = '22023';
    end if;
    if item_color is not null and length(item_color) > 60 then
      raise exception 'Color must be no more than 60 characters' using errcode = '22023';
    end if;
    if item_storage_gb is not null and item_storage_gb <= 0 then
      raise exception 'Storage must be greater than zero' using errcode = '22023';
    end if;
    if item_cost is null or item_cost < 0 or item_unit_price is null or item_unit_price <= 0 then
      raise exception 'Cost cannot be negative and sold price must be greater than zero' using errcode = '22023';
    end if;
    if item_quantity is null or item_quantity < 1
      or item_stock_on_hand is null or item_stock_on_hand < item_quantity
      or item_reorder_level < 0 then
      raise exception 'Stock on hand must cover the quantity sold and reorder level cannot be negative' using errcode = '22023';
    end if;

    item_sku := coalesce(
      item_sku,
      'AUTO-' || upper(replace(pg_catalog.gen_random_uuid()::text, '-', ''))
    );
    insert into public.products (
      organization_id, sku, name, category, price, cost, created_by,
      brand, model, color, storage_gb
    ) values (
      actor.organization_id, item_sku, item_name, 'Phones', item_unit_price,
      item_cost, actor.id, item_brand, item_model, item_color, item_storage_gb
    )
    returning id into new_product_id;

    insert into public.inventory (
      organization_id, branch_id, product_id, quantity, reorder_level
    )
    select b.organization_id, b.id, new_product_id,
      case when b.id = p_branch_id then item_stock_on_hand else 0 end,
      item_reorder_level
    from public.branches b
    where b.organization_id = actor.organization_id
      and b.active;

    insert into public.stock_movements (
      organization_id, branch_id, product_id, actor_id, movement_type, quantity_delta
    ) values (
      actor.organization_id, p_branch_id, new_product_id, actor.id, 'restock', item_stock_on_hand
    );

    merged_items := merged_items || jsonb_build_array(jsonb_build_object(
      'product_id', new_product_id,
      'quantity', item_quantity,
      'unit_price', item_unit_price
    ));
  end loop;

  if jsonb_array_length(merged_items) = 0 then
    raise exception 'A sale must contain at least one product' using errcode = '22023';
  end if;

  sale_id := public.create_sale(
    p_branch_id,
    merged_items,
    p_payment_method,
    p_customer_name,
    p_customer_id
  );
  return sale_id;
end;
$$;

revoke all on function public.create_sale_with_new_products(uuid, jsonb, jsonb, text, text, uuid) from public, anon;
grant execute on function public.create_sale_with_new_products(uuid, jsonb, jsonb, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
