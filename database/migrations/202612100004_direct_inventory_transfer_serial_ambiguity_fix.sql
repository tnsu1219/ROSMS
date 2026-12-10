create or replace function public.transfer_inventory_stock(
  p_source_branch_id uuid,
  p_destination_branch_id uuid,
  p_product_id uuid,
  p_quantity integer,
  p_serial_ids uuid[] default '{}'::uuid[],
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  product_row public.products%rowtype;
  source_stock public.inventory%rowtype;
  transfer_id uuid := gen_random_uuid();
  transfer_serial_ids uuid[] := coalesce(p_serial_ids, '{}'::uuid[]);
  selected_serial_id uuid;
  serial_update_count integer;
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null or actor.role not in ('admin', 'manager', 'inventory_officer') then
    raise exception 'You do not have permission to transfer stock' using errcode = '42501';
  end if;
  if p_source_branch_id is null or p_destination_branch_id is null
      or p_source_branch_id = p_destination_branch_id
      or not exists (
        select 1 from public.branches branch
        where branch.id = p_source_branch_id
          and branch.organization_id = actor.organization_id
          and branch.active
      )
      or not exists (
        select 1 from public.branches branch
        where branch.id = p_destination_branch_id
          and branch.organization_id = actor.organization_id
          and branch.active
      )
      or (actor.role <> 'admin' and actor.branch_id is distinct from p_source_branch_id) then
    raise exception 'Choose two active branches in your organization and an authorized source branch'
      using errcode = '42501';
  end if;
  if p_product_id is null or p_quantity is null or p_quantity < 1 then
    raise exception 'Transfer quantity must be a positive whole number' using errcode = '22023';
  end if;
  if cardinality(transfer_serial_ids) <> (
    select count(distinct serials.serial_id)
    from unnest(transfer_serial_ids) as serials(serial_id)
  ) then
    raise exception 'Serial identifiers must be unique' using errcode = '22023';
  end if;

  select * into product_row
  from public.products
  where id = p_product_id
    and organization_id = actor.organization_id
    and active
  for share;
  if product_row.id is null then
    raise exception 'Product not found or inactive' using errcode = 'P0002';
  end if;
  if product_row.is_serialized and cardinality(transfer_serial_ids) <> p_quantity then
    raise exception 'Select one available serial number for each unit' using errcode = '22023';
  end if;
  if not product_row.is_serialized and cardinality(transfer_serial_ids) <> 0 then
    raise exception 'Serial numbers are only valid for serialized products' using errcode = '22023';
  end if;

  perform stock.id
  from public.inventory stock
  where stock.organization_id = actor.organization_id
    and stock.product_id = p_product_id
    and stock.branch_id in (p_source_branch_id, p_destination_branch_id)
  order by stock.branch_id
  for update;

  select * into source_stock
  from public.inventory stock
  where stock.organization_id = actor.organization_id
    and stock.branch_id = p_source_branch_id
    and stock.product_id = p_product_id
  for update;
  if source_stock.id is null or source_stock.quantity < p_quantity then
    raise exception 'Insufficient stock at the source branch' using errcode = 'P0001';
  end if;

  if product_row.is_serialized then
    for selected_serial_id in
      select unnest(transfer_serial_ids) order by 1
    loop
      perform serial.id
      from public.product_serials serial
      where serial.id = selected_serial_id
        and serial.organization_id = actor.organization_id
        and serial.product_id = p_product_id
        and serial.branch_id = p_source_branch_id
        and serial.status = 'in_stock'
      for update;
      if not found then
        raise exception 'A selected serial number is not available at the source branch'
          using errcode = 'P0001';
      end if;
    end loop;
  end if;

  insert into public.inventory_transfers (
    id, organization_id, source_branch_id, destination_branch_id, status,
    notes, requested_by, dispatched_by, received_by, dispatched_at, received_at
  ) values (
    transfer_id, actor.organization_id, p_source_branch_id, p_destination_branch_id, 'received',
    nullif(trim(p_notes), ''), actor.id, actor.id, actor.id, now(), now()
  );

  update public.inventory
  set quantity = quantity - p_quantity, updated_at = now()
  where id = source_stock.id;

  insert into public.inventory (organization_id, branch_id, product_id, quantity)
  values (actor.organization_id, p_destination_branch_id, p_product_id, p_quantity)
  on conflict (branch_id, product_id) do update
    set quantity = public.inventory.quantity + excluded.quantity,
        updated_at = now();

  if product_row.is_serialized then
    update public.product_serials
    set branch_id = p_destination_branch_id
    where id = any(transfer_serial_ids)
      and organization_id = actor.organization_id
      and product_id = p_product_id
      and branch_id = p_source_branch_id
      and status = 'in_stock';
    get diagnostics serial_update_count = row_count;
    if serial_update_count <> p_quantity then
      raise exception 'Unable to move all selected serial numbers' using errcode = 'P0001';
    end if;
  end if;

  insert into public.inventory_transfer_items (
    organization_id, transfer_id, product_id, quantity, serial_ids
  ) values (
    actor.organization_id, transfer_id, p_product_id, p_quantity, transfer_serial_ids
  );

  insert into public.stock_movements (
    organization_id, branch_id, product_id, actor_id, movement_type, quantity_delta, reference_id
  ) values
    (actor.organization_id, p_source_branch_id, p_product_id, actor.id, 'transfer_out', -p_quantity, transfer_id),
    (actor.organization_id, p_destination_branch_id, p_product_id, actor.id, 'transfer_in', p_quantity, transfer_id);

  return transfer_id;
end;
$$;

revoke all on function public.transfer_inventory_stock(uuid, uuid, uuid, integer, uuid[], text) from public, anon;
grant execute on function public.transfer_inventory_stock(uuid, uuid, uuid, integer, uuid[], text) to authenticated;
revoke all on function public.create_inventory_transfer(uuid, uuid, jsonb, text) from authenticated;

notify pgrst, 'reload schema';
