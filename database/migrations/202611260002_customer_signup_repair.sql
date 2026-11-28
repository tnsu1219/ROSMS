-- Repairs customer signup independently of the payment migration.
-- Safe to run after migrations 202611170001 through 202611210001.

alter table public.customers
  add column if not exists auth_user_id uuid references auth.users(id) on delete cascade;

create unique index if not exists customers_auth_user_id_uidx
  on public.customers(auth_user_id)
  where auth_user_id is not null;

create table if not exists public.team_invites (
  email text primary key check (email = lower(trim(email))),
  invitation_token text not null unique,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  role text not null check (role in ('admin', 'manager', 'cashier', 'inventory_officer')),
  created_at timestamptz not null default now(),
  foreign key (organization_id, branch_id)
    references public.branches(organization_id, id) on delete cascade
);

alter table public.team_invites enable row level security;
revoke all on public.team_invites from public, anon, authenticated;
grant all on public.team_invites to service_role;

alter table public.profiles
  drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check
  check (role in ('admin', 'manager', 'cashier', 'inventory_officer'));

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
    -- Older project databases use the one-use invitation queue; the Edge Function
    -- checks for a trigger-created profile and inserts one if it was not created.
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

do $$
declare
  existing_trigger record;
begin
  for existing_trigger in
    select tgname
    from pg_catalog.pg_trigger
    where tgrelid = 'auth.users'::regclass
      and not tgisinternal
      and tgfoid = 'public.handle_new_user()'::regprocedure
  loop
    execute format(
      'drop trigger %I on auth.users',
      existing_trigger.tgname
    );
  end loop;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

notify pgrst, 'reload schema';
