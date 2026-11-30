create or replace function public.archive_product(p_product_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor public.profiles%rowtype;
  archived_product_id uuid;
begin
  select * into actor
  from public.profiles
  where id = (select auth.uid());

  if actor.id is null or actor.role <> 'admin' then
    raise exception 'Only an administrator can remove catalog products' using errcode = '42501';
  end if;

  update public.products
  set active = false
  where id = p_product_id
    and organization_id = actor.organization_id
    and active
  returning id into archived_product_id;

  if archived_product_id is null then
    raise exception 'Active product not found in this organization' using errcode = 'P0002';
  end if;

  return archived_product_id;
end;
$$;

revoke all on function public.archive_product(uuid) from public, anon;
grant execute on function public.archive_product(uuid) to authenticated;

notify pgrst, 'reload schema';
