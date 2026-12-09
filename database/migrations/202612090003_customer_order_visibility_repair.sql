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
