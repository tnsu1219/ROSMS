alter table public.sale_items
  add column product_name text;

update public.sale_items item
set product_name = product.name
from public.products product
where product.id = item.product_id;

alter table public.sale_items
  alter column product_name set not null,
  alter column product_id drop not null;

alter table public.sale_items
  drop constraint if exists sale_items_product_id_fkey,
  add constraint sale_items_product_id_fkey
    foreign key (product_id) references public.products(id) on delete set null;

alter table public.customer_order_items
  alter column product_id drop not null;

alter table public.customer_order_items
  drop constraint if exists customer_order_items_product_id_fkey,
  add constraint customer_order_items_product_id_fkey
    foreign key (product_id) references public.products(id) on delete set null;

alter table public.stock_movements
  add column product_name text;

update public.stock_movements movement
set product_name = product.name
from public.products product
where product.id = movement.product_id
  and product.organization_id = movement.organization_id;

alter table public.stock_movements
  alter column product_name set not null,
  alter column product_id drop not null;

alter table public.stock_movements
  drop constraint if exists stock_movements_organization_id_product_id_fkey,
  add constraint stock_movements_organization_id_product_id_fkey
    foreign key (organization_id, product_id)
    references public.products(organization_id, id)
    on delete set null (product_id);

alter table public.inventory_transfer_items
  add column product_name text;

update public.inventory_transfer_items item
set product_name = product.name
from public.products product
where product.id = item.product_id
  and product.organization_id = item.organization_id;

alter table public.inventory_transfer_items
  alter column product_name set not null,
  alter column product_id drop not null;

alter table public.inventory_transfer_items
  drop constraint if exists inventory_transfer_items_organization_id_product_id_fkey,
  add constraint inventory_transfer_items_organization_id_product_id_fkey
    foreign key (organization_id, product_id)
    references public.products(organization_id, id)
    on delete set null (product_id);

alter table public.product_serials
  add column product_name text;

update public.product_serials serial
set product_name = product.name
from public.products product
where product.id = serial.product_id
  and product.organization_id = serial.organization_id;

alter table public.product_serials
  alter column product_name set not null,
  alter column product_id drop not null;

alter table public.product_serials
  drop constraint if exists product_serials_organization_id_product_id_fkey,
  add constraint product_serials_organization_id_product_id_fkey
    foreign key (organization_id, product_id)
    references public.products(organization_id, id)
    on delete set null (product_id);

create or replace function public.snapshot_product_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.product_id is not null then
    select product.name
    into new.product_name
    from public.products product
    where product.id = new.product_id
      and product.organization_id = new.organization_id;

    if new.product_name is null then
      raise exception 'Product not found in this organization'
        using errcode = 'P0002';
    end if;
  elsif nullif(trim(new.product_name), '') is null then
    raise exception 'Product name is required for historical records'
      using errcode = '22023';
  end if;

  return new;
end;
$$;

create trigger sale_items_snapshot_product_name
before insert or update of product_id on public.sale_items
for each row execute function public.snapshot_product_name();

create trigger stock_movements_snapshot_product_name
before insert or update of product_id on public.stock_movements
for each row execute function public.snapshot_product_name();

create trigger inventory_transfer_items_snapshot_product_name
before insert or update of product_id on public.inventory_transfer_items
for each row execute function public.snapshot_product_name();

create trigger product_serials_snapshot_product_name
before insert or update of product_id on public.product_serials
for each row execute function public.snapshot_product_name();

create or replace function public.delete_product_preserving_history(p_product_id uuid)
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
    raise exception 'Only an administrator can permanently delete products'
      using errcode = '42501';
  end if;

  select * into product_row
  from public.products
  where id = p_product_id
    and organization_id = actor.organization_id
  for update;

  if not found then
    raise exception 'Product not found in this organization' using errcode = 'P0002';
  end if;

  perform 1
  from public.customer_order_items item
  join public.customer_orders orders on orders.id = item.order_id
  where item.product_id = p_product_id
    and item.organization_id = actor.organization_id
  for update of orders;

  if exists (
    select 1
    from public.customer_order_items item
    join public.customer_orders orders on orders.id = item.order_id
    where item.product_id = p_product_id
      and item.organization_id = actor.organization_id
      and orders.status in ('pending', 'confirmed', 'ready')
  ) then
    raise exception 'Product is in an open customer order; complete or cancel the order before deleting it'
      using errcode = 'P0001';
  end if;

  perform 1
  from public.inventory_transfer_items item
  join public.inventory_transfers transfers on transfers.id = item.transfer_id
  where item.product_id = p_product_id
    and item.organization_id = actor.organization_id
  for update of transfers;

  if exists (
    select 1
    from public.inventory_transfer_items item
    join public.inventory_transfers transfers on transfers.id = item.transfer_id
    where item.product_id = p_product_id
      and item.organization_id = actor.organization_id
      and transfers.status in ('requested', 'approved', 'dispatched')
  ) then
    raise exception 'Product is in an active inventory transfer; complete or reject the transfer before deleting it'
      using errcode = 'P0001';
  end if;

  perform 1
  from public.product_serials
  where organization_id = actor.organization_id
    and product_id = p_product_id
  for update;

  if exists (
    select 1
    from public.product_serials
    where organization_id = actor.organization_id
      and product_id = p_product_id
      and status in ('reserved', 'in_transit')
  ) then
    raise exception 'Product has reserved or in-transit serials; resolve them before deleting it'
      using errcode = 'P0001';
  end if;

  perform 1
  from public.inventory
  where organization_id = actor.organization_id
    and product_id = p_product_id
  for update;

  insert into public.stock_movements (
    organization_id, branch_id, product_id, actor_id, movement_type, quantity_delta, reference_id
  )
  select inventory.organization_id, inventory.branch_id, inventory.product_id,
         actor.id, 'adjustment', -inventory.quantity, product_row.id
  from public.inventory inventory
  where inventory.organization_id = actor.organization_id
    and inventory.product_id = p_product_id
    and inventory.quantity > 0;

  update public.product_serials
  set status = 'retired'
  where organization_id = actor.organization_id
    and product_id = p_product_id
    and status = 'in_stock';

  delete from public.products
  where id = product_row.id
    and organization_id = actor.organization_id;

  return product_row.image_path;
end;
$$;

revoke all on function public.delete_product_preserving_history(uuid) from public, anon;
grant execute on function public.delete_product_preserving_history(uuid) to authenticated;

create or replace function public.delete_product_permanently(p_product_id uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select public.delete_product_preserving_history(p_product_id);
$$;

revoke all on function public.delete_product_permanently(uuid) from public, anon;
grant execute on function public.delete_product_permanently(uuid) to authenticated;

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
      and product_id is not null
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
    raise exception 'Only an administrator can permanently delete sales'
      using errcode = '42501';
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
    raise exception 'Only completed or voided sales can be permanently deleted'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.sale_items
    where sale_id = sale_row.id
      and organization_id = actor.organization_id
  ) then
    raise exception 'Sale has no recorded items and cannot be permanently deleted'
      using errcode = '22023';
  end if;

  if sale_row.status = 'completed' then
    for sale_item in
      select product_id, sum(quantity)::integer as quantity
      from public.sale_items
      where sale_id = sale_row.id
        and organization_id = actor.organization_id
        and product_id is not null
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
