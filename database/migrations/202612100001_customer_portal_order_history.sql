create or replace function public.list_customer_portal_orders()
returns table (
  id uuid,
  branch_id uuid,
  status text,
  note text,
  subtotal numeric,
  tax numeric,
  total numeric,
  sales_id uuid,
  payment_method text,
  payment_status text,
  payment_reference text,
  payment_proof_path text,
  created_at timestamptz,
  items jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  linked_customer_id uuid;
begin
  select c.id
  into linked_customer_id
  from public.customers c
  where c.auth_user_id = (select auth.uid());

  if linked_customer_id is null then
    raise exception 'Customer account not found.' using errcode = '42501';
  end if;

  return query
  select
    o.id,
    o.branch_id,
    o.status,
    o.note,
    o.subtotal,
    o.tax,
    o.total,
    o.sales_id,
    o.payment_method,
    o.payment_status,
    o.payment_reference,
    o.payment_proof_path,
    o.created_at,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'product_name', i.product_name,
          'quantity', i.quantity,
          'unit_price', i.unit_price,
          'line_total', i.line_total
        )
        order by i.id
      ) filter (where i.id is not null),
      '[]'::jsonb
    )
  from public.customer_orders o
  left join public.customer_order_items i on i.order_id = o.id
  where o.customer_id = linked_customer_id
  group by o.id
  order by o.created_at desc, o.id desc
  limit 100;
end;
$$;

alter function public.list_customer_portal_orders() owner to postgres;
revoke all on function public.list_customer_portal_orders() from public, anon;
grant execute on function public.list_customer_portal_orders() to authenticated;

notify pgrst, 'reload schema';
