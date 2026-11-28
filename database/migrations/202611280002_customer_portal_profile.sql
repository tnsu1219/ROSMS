create or replace function public.ensure_customer_profile()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text;
  actor_metadata jsonb;
  selected_organization_id uuid;
  matching_customer_count bigint;
  customer_id uuid;
  linked_user_id uuid;
  customer_name text;
  customer_phone text;
begin
  if actor_id is null then
    raise exception 'Sign in to load your customer account.'
      using errcode = '42501';
  end if;

  select c.id
  into customer_id
  from public.customers c
  where c.auth_user_id = actor_id;

  if found then
    return customer_id;
  end if;

  select u.email, u.raw_user_meta_data
  into actor_email, actor_metadata
  from auth.users u
  where u.id = actor_id;

  if actor_email is null
    or coalesce(actor_metadata ->> 'account_type', '') <> 'customer' then
    raise exception 'A customer account is required to load the customer portal.'
      using errcode = '42501';
  end if;

  begin
    selected_organization_id := nullif(
      trim(actor_metadata ->> 'organization_id'),
      ''
    )::uuid;
  exception when invalid_text_representation then
    raise exception 'The customer account has an invalid store selection.'
      using errcode = '22023';
  end;

  if selected_organization_id is null
    or not exists (
      select 1
      from public.organizations o
      where o.id = selected_organization_id
    ) then
    raise exception 'The customer account store is unavailable.'
      using errcode = '22023';
  end if;

  select count(*)
  into matching_customer_count
  from public.customers c
  where c.organization_id = selected_organization_id
    and lower(trim(coalesce(c.email, ''))) = lower(trim(actor_email));

  if matching_customer_count > 1 then
    raise exception 'More than one customer record matches this email and store. Ask the store administrator to resolve the duplicates.'
      using errcode = '23505';
  end if;

  if matching_customer_count = 1 then
    select c.id, c.auth_user_id
    into customer_id, linked_user_id
    from public.customers c
    where c.organization_id = selected_organization_id
      and lower(trim(coalesce(c.email, ''))) = lower(trim(actor_email))
    for update;

    if linked_user_id is not null and linked_user_id <> actor_id then
      raise exception 'The matching customer record is linked to another sign-in. Ask the store administrator to review it.'
        using errcode = '23505';
    end if;

    update public.customers c
    set auth_user_id = actor_id
    where c.id = customer_id
      and c.auth_user_id is null;

    return customer_id;
  end if;

  customer_name := left(
    coalesce(
      nullif(trim(actor_metadata ->> 'full_name'), ''),
      nullif(split_part(actor_email, '@', 1), ''),
      'Customer'
    ),
    160
  );
  customer_phone := nullif(left(trim(actor_metadata ->> 'phone'), 40), '');

  begin
    insert into public.customers (
      organization_id,
      auth_user_id,
      name,
      email,
      phone
    )
    values (
      selected_organization_id,
      actor_id,
      customer_name,
      lower(trim(actor_email)),
      customer_phone
    )
    returning id into customer_id;
  exception when unique_violation then
    select c.id
    into customer_id
    from public.customers c
    where c.auth_user_id = actor_id;

    if not found then
      raise;
    end if;
  end;

  return customer_id;
end;
$$;

create or replace function public.get_customer_portal_profile()
returns table (
  id uuid,
  organization_id uuid,
  name text,
  email text,
  phone text,
  address text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.ensure_customer_profile();

  return query
  select c.id, c.organization_id, c.name, c.email, c.phone, c.address
  from public.customers c
  where c.auth_user_id = auth.uid();
end;
$$;

revoke all on function public.ensure_customer_profile() from public, anon;
revoke all on function public.get_customer_portal_profile() from public, anon;
grant execute on function public.ensure_customer_profile() to authenticated;
grant execute on function public.get_customer_portal_profile() to authenticated;

notify pgrst, 'reload schema';
