drop function if exists public.get_customer_portal_profile();

create function public.get_customer_portal_profile()
returns table (
  id uuid,
  organization_id uuid,
  name text,
  email text,
  phone text,
  address text,
  branch_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.ensure_customer_profile();

  return query
  select c.id, c.organization_id, c.name, c.email, c.phone, c.address, c.branch_id
  from public.customers c
  where c.auth_user_id = auth.uid();
end;
$$;

revoke all on function public.get_customer_portal_profile() from public, anon;
grant execute on function public.get_customer_portal_profile() to authenticated;

notify pgrst, 'reload schema';
