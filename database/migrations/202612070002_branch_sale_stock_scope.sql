create or replace function public.create_sale(
  p_branch_id uuid,
  p_items jsonb,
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
  product_row public.products%rowtype;
  inventory_row public.inventory%rowtype;
  customer_row public.customers%rowtype;
  sale_id uuid;
  receipt text;
  item jsonb;
  item_product_id uuid;
  item_quantity integer;
  aggregate_quantity bigint;
  item_unit_price numeric(12, 2);
  item_subtotal numeric(12, 2);
  item_cost numeric(12, 2);
  sale_subtotal numeric(12, 2) := 0;
  sale_cost numeric(12, 2) := 0;
  tax_rate numeric(5, 4);
  sale_tax numeric(12, 2);
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null
    or actor.role not in ('admin', 'manager', 'cashier')
    or not public.can_access_branch(p_branch_id) then
    raise exception 'You do not have permission to sell at this branch' using errcode = '42501';
  end if;
  if p_payment_method not in ('cash', 'card', 'mobile', 'telebirr', 'cbe') then
    raise exception 'Unsupported payment method' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A sale must contain at least one product' using errcode = '22023';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as requested(product_id uuid, quantity integer)
    where product_id is null or quantity is null or quantity < 1
  ) then
    raise exception 'Product quantity must be positive' using errcode = '22023';
  end if;

  if p_customer_id is not null then
    select * into customer_row
    from public.customers
    where id = p_customer_id
      and organization_id = actor.organization_id
      and (branch_id is null or branch_id = p_branch_id);
    if customer_row.id is null then
      raise exception 'Customer not found for this branch' using errcode = 'P0002';
    end if;
  end if;

  select o.tax_rate into tax_rate
  from public.organizations o
  where o.id = actor.organization_id;

  for item in
    select jsonb_build_object('product_id', requested.product_id, 'quantity', requested.quantity)
    from (
      select product_id, sum(quantity)::bigint as quantity
      from jsonb_to_recordset(p_items) as requested(product_id uuid, quantity integer)
      group by product_id
      order by product_id
    ) requested
  loop
    item_product_id := (item ->> 'product_id')::uuid;
    aggregate_quantity := (item ->> 'quantity')::bigint;
    select * into product_row
    from public.products
    where id = item_product_id
      and organization_id = actor.organization_id
      and active;
    if product_row.id is null then
      raise exception 'Product not found or inactive' using errcode = 'P0002';
    end if;
    select * into inventory_row
    from public.inventory
    where organization_id = actor.organization_id
      and branch_id = p_branch_id
      and product_id = item_product_id
    for update;
    if inventory_row.id is null or inventory_row.quantity < aggregate_quantity then
      raise exception 'Insufficient stock for %', product_row.name using errcode = 'P0001';
    end if;
  end loop;

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_product_id := (item ->> 'product_id')::uuid;
    item_quantity := (item ->> 'quantity')::integer;
    select * into product_row
    from public.products
    where id = item_product_id
      and organization_id = actor.organization_id
      and active;
    if product_row.id is null then
      raise exception 'Product not found or inactive' using errcode = 'P0002';
    end if;
    item_unit_price := coalesce(
      nullif(item ->> 'unit_price', '')::numeric,
      product_row.price
    );
    if item_unit_price < 0 then
      raise exception 'Sold price cannot be negative' using errcode = '22023';
    end if;
    item_subtotal := item_unit_price * item_quantity;
    item_cost := product_row.cost * item_quantity;
    sale_subtotal := sale_subtotal + item_subtotal;
    sale_cost := sale_cost + item_cost;
  end loop;

  sale_tax := round(sale_subtotal * tax_rate, 2);
  sale_id := gen_random_uuid();
  receipt := 'R-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-' || upper(substr(replace(sale_id::text, '-', ''), 1, 8));

  insert into public.sales (
    id, organization_id, branch_id, cashier_id, customer_id, receipt_number, customer_name,
    payment_method, subtotal, tax, total, cost_total
  ) values (
    sale_id, actor.organization_id, p_branch_id, actor.id, p_customer_id, receipt,
    coalesce(nullif(trim(p_customer_name), ''), customer_row.name, 'Walk-in customer'),
    p_payment_method, sale_subtotal, sale_tax, sale_subtotal + sale_tax, sale_cost
  );

  for item in select value from jsonb_array_elements(p_items)
  loop
    item_product_id := (item ->> 'product_id')::uuid;
    item_quantity := (item ->> 'quantity')::integer;
    select * into product_row
    from public.products
    where id = item_product_id
      and organization_id = actor.organization_id;
    item_unit_price := coalesce(
      nullif(item ->> 'unit_price', '')::numeric,
      product_row.price
    );

    update public.inventory
    set quantity = quantity - item_quantity,
        updated_at = now()
    where organization_id = actor.organization_id
      and branch_id = p_branch_id
      and product_id = item_product_id;
    if not found then
      raise exception 'Inventory record is missing for a sold product' using errcode = 'P0001';
    end if;

    insert into public.sale_items (
      organization_id, sale_id, product_id, quantity, unit_price, unit_cost, line_total
    ) values (
      actor.organization_id, sale_id, product_row.id, item_quantity,
      item_unit_price, product_row.cost, item_unit_price * item_quantity
    );
    insert into public.stock_movements (
      organization_id, branch_id, product_id, actor_id, movement_type, quantity_delta, reference_id
    ) values (
      actor.organization_id, p_branch_id, product_row.id, actor.id, 'sale', -item_quantity, sale_id
    );
  end loop;

  return sale_id;
end;
$$;

revoke all on function public.create_sale(uuid, jsonb, text, text, uuid) from public, anon;
grant execute on function public.create_sale(uuid, jsonb, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
