drop function if exists public.get_customer_portal_profile();

create function public.get_customer_portal_profile()
returns table (
  id uuid,
  organization_id uuid,
  name text,
  email text,
  phone text,
  address text,
  organization_name text,
  organization_currency text,
  organization_tax_rate numeric,
  telebirr_account_name text,
  telebirr_account_number text,
  cbe_birr_account_name text,
  cbe_birr_account_number text,
  branch_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  linked_customer_id uuid;
begin
  linked_customer_id := public.ensure_customer_profile();

  if not exists (
    select 1
    from public.customers c
    join public.organizations o on o.id = c.organization_id
    where c.id = linked_customer_id
      and c.auth_user_id = actor_id
  ) then
    raise exception 'The customer sign-in is linked to a profile without an available store.'
      using errcode = 'P0002';
  end if;

  return query
  select
    c.id,
    c.organization_id,
    c.name,
    c.email,
    c.phone,
    c.address,
    o.name,
    o.currency,
    o.tax_rate,
    o.telebirr_account_name,
    o.telebirr_account_number,
    o.cbe_birr_account_name,
    o.cbe_birr_account_number,
    c.branch_id
  from public.customers c
  join public.organizations o on o.id = c.organization_id
  where c.id = linked_customer_id
    and c.auth_user_id = actor_id;
end;
$$;

revoke all on function public.get_customer_portal_profile() from public, anon;
grant execute on function public.get_customer_portal_profile() to authenticated;

notify pgrst, 'reload schema';
