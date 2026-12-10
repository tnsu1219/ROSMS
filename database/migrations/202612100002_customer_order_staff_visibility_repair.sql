create or replace function public.current_customer_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
  from public.customers c
  where c.auth_user_id = (select auth.uid())
$$;

create or replace function public.current_customer_organization_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.organization_id
  from public.customers c
  where c.auth_user_id = (select auth.uid())
$$;

alter function public.current_customer_id() owner to postgres;
alter function public.current_customer_organization_id() owner to postgres;
revoke all on function public.current_customer_id() from public, anon;
revoke all on function public.current_customer_organization_id() from public, anon;
grant execute on function public.current_customer_id() to authenticated;
grant execute on function public.current_customer_organization_id() to authenticated;

alter table public.customer_orders enable row level security;
alter table public.customer_order_items enable row level security;

drop policy if exists "customers and branch staff can read customer orders"
  on public.customer_orders;
create policy "customers and branch staff can read customer orders"
  on public.customer_orders for select to authenticated
  using (
    customer_id = (select public.current_customer_id())
    or (
      organization_id = (select public.current_organization_id())
      and (select public.can_access_branch(branch_id))
    )
  );

drop policy if exists "customers and branch staff can read customer order items"
  on public.customer_order_items;
create policy "customers and branch staff can read customer order items"
  on public.customer_order_items for select to authenticated
  using (
    exists (
      select 1
      from public.customer_orders o
      where o.id = order_id
        and (
          o.customer_id = (select public.current_customer_id())
          or (
            o.organization_id = (select public.current_organization_id())
            and (select public.can_access_branch(o.branch_id))
          )
        )
    )
  );

revoke all on public.customer_orders, public.customer_order_items from anon;
grant select on public.customer_orders, public.customer_order_items to authenticated;

notify pgrst, 'reload schema';
