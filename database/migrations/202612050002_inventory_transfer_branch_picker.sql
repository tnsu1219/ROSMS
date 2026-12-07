create or replace function public.list_inventory_transfer_branches()
returns table (id uuid, name text)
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
      or actor.role not in ('admin', 'manager', 'inventory_officer') then
    raise exception 'You do not have permission to request inventory transfers'
      using errcode = '42501';
  end if;

  if actor.role <> 'admin'
      and (actor.branch_id is null or not public.can_access_branch(actor.branch_id)) then
    raise exception 'Assign an active source branch before requesting transfers'
      using errcode = '42501';
  end if;

  return query
  select branch.id, branch.name
  from public.branches as branch
  where branch.organization_id = actor.organization_id
    and branch.active
  order by branch.name;
end;
$$;

revoke all on function public.list_inventory_transfer_branches() from public;
grant execute on function public.list_inventory_transfer_branches() to authenticated;
