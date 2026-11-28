-- Require an admin-created one-use invitation before creating staff auth users.
-- The Edge Function supports both trigger-created and direct profile creation.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_organization_id uuid;
  new_branch_id uuid;
  display_name text;
  customer_id uuid;
  pending_invite public.team_invites%rowtype;
begin
  if coalesce(new.raw_user_meta_data ->> 'account_type', '') = 'customer' then
    begin
      selected_organization_id := nullif(
        trim(new.raw_user_meta_data ->> 'organization_id'),
        ''
      )::uuid;
    exception when invalid_text_representation then
      raise exception 'Choose a valid store for customer signup.'
        using errcode = '22023';
    end;

    if selected_organization_id is null
      or not exists (
        select 1
        from public.organizations
        where id = selected_organization_id
      ) then
      raise exception 'The selected store is unavailable.'
        using errcode = '22023';
    end if;

    display_name := coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Customer'
    );

    select c.id
    into customer_id
    from public.customers c
    where c.organization_id = selected_organization_id
      and lower(coalesce(c.email, '')) = lower(coalesce(new.email, ''))
      and c.auth_user_id is null
    order by c.created_at
    limit 1
    for update;

    if customer_id is not null then
      update public.customers
      set auth_user_id = new.id,
          name = display_name,
          phone = coalesce(
            nullif(trim(new.raw_user_meta_data ->> 'phone'), ''),
            phone
          )
      where id = customer_id;
    elsif not exists (
      select 1
      from public.customers
      where organization_id = selected_organization_id
        and auth_user_id = new.id
    ) then
      insert into public.customers (
        organization_id,
        auth_user_id,
        name,
        email,
        phone
      )
      values (
        selected_organization_id,
        new.id,
        display_name,
        lower(trim(coalesce(new.email, ''))),
        nullif(trim(new.raw_user_meta_data ->> 'phone'), '')
      );
    end if;

    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(487392105);

  if exists (select 1 from public.profiles limit 1) then
    select *
    into pending_invite
    from public.team_invites
    where email = lower(trim(new.email))
      and invitation_token = new.raw_user_meta_data ->> 'team_invite_token'
    for update;

    if not found then
      raise exception 'User accounts must be created through the authenticated team invitation flow.'
        using errcode = '42501';
    end if;

    insert into public.profiles (
      id, organization_id, branch_id, full_name, email, role
    )
    values (
      new.id,
      pending_invite.organization_id,
      pending_invite.branch_id,
      pending_invite.full_name,
      lower(trim(new.email)),
      pending_invite.role
    );

    delete from public.team_invites
    where email = pending_invite.email;
    return new;
  end if;

  display_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Admin'
  );

  insert into public.organizations (name)
  values (
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'organization_name'), ''),
      'My organization'
    )
  )
  returning id into selected_organization_id;

  insert into public.branches (organization_id, name)
  values (
    selected_organization_id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'branch_name'), ''),
      'Main branch'
    )
  )
  returning id into new_branch_id;

  insert into public.profiles (
    id,
    organization_id,
    branch_id,
    full_name,
    email,
    role
  )
  values (
    new.id,
    selected_organization_id,
    new_branch_id,
    display_name,
    lower(trim(new.email)),
    'admin'
  );

  return new;
end;
$$;

notify pgrst, 'reload schema';
