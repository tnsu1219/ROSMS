create or replace function public.submit_customer_order_payment_reference(
  p_order_id uuid,
  p_reference text,
  p_proof_path text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  linked_customer_id uuid;
  order_row public.customer_orders%rowtype;
  normalized_reference text;
  expected_path_prefix text;
begin
  normalized_reference := nullif(trim(p_reference), '');
  if normalized_reference is null
    or length(normalized_reference) < 4
    or length(normalized_reference) > 120 then
    raise exception 'Enter a payment reference between 4 and 120 characters.'
      using errcode = '22023';
  end if;

  select c.id
  into linked_customer_id
  from public.customers c
  where c.auth_user_id = (select auth.uid());
  if linked_customer_id is null then
    raise exception 'Customer account not found.' using errcode = '42501';
  end if;

  select *
  into order_row
  from public.customer_orders o
  where o.id = p_order_id
    and o.customer_id = linked_customer_id
  for update;
  if order_row.id is null then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  if order_row.status not in ('confirmed', 'ready') then
    raise exception 'Wait for the branch to confirm your order before submitting payment.'
      using errcode = '22023';
  end if;
  if order_row.payment_method not in ('telebirr', 'cbe') then
    raise exception 'This order does not use a bank transfer.'
      using errcode = '22023';
  end if;
  if order_row.payment_status not in ('awaiting_reference', 'rejected') then
    raise exception 'This order is not accepting a payment reference.'
      using errcode = '22023';
  end if;
  if order_row.payment_reference is not null
    and lower(trim(order_row.payment_reference)) = lower(normalized_reference) then
    raise exception 'Submit a new transaction reference.'
      using errcode = '22023';
  end if;
  if exists (
    select 1
    from public.customer_orders o
    where o.organization_id = order_row.organization_id
      and o.payment_method = order_row.payment_method
      and lower(trim(o.payment_reference)) = lower(normalized_reference)
      and o.id <> order_row.id
  ) then
    raise exception 'That payment reference has already been used for another order.'
      using errcode = '23505';
  end if;

  expected_path_prefix := order_row.organization_id::text || '/'
    || order_row.customer_id::text || '/' || order_row.id::text || '/';
  if p_proof_path is null
    or p_proof_path !~ (
      '^' || expected_path_prefix
      || '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
    )
    or not exists (
      select 1
      from storage.objects so
      where so.bucket_id = 'customer-payment-proofs'
        and so.name = p_proof_path
    ) then
    raise exception 'Upload a valid payment screenshot for this order.'
      using errcode = '22023';
  end if;

  update public.customer_orders
  set payment_reference = normalized_reference,
      payment_proof_path = p_proof_path,
      payment_status = 'reference_submitted',
      payment_reviewed_by = null,
      payment_reviewed_at = null,
      updated_at = now()
  where id = order_row.id;
  return order_row.id;
end;
$$;

revoke all on function public.submit_customer_order_payment_reference(uuid, text, text) from public, anon;
grant execute on function public.submit_customer_order_payment_reference(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
