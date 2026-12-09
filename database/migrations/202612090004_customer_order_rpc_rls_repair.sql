do $$
declare
  function_signature text;
  function_oid regprocedure;
  is_security_definer boolean;
  found_rpc boolean := false;
begin
  foreach function_signature in array array[
    'public.create_customer_order(uuid,jsonb,text,text)',
    'public.create_customer_order(uuid,jsonb,text)'
  ]
  loop
    function_oid := to_regprocedure(function_signature);
    if function_oid is null then
      continue;
    end if;

    select p.prosecdef
    into is_security_definer
    from pg_proc p
    where p.oid = function_oid;

    if not is_security_definer then
      raise exception 'The customer order RPC must be SECURITY DEFINER before its ownership can be repaired.';
    end if;

    execute format('alter function %s owner to postgres', function_oid);
    execute format('revoke all on function %s from public, anon', function_oid);
    execute format('grant execute on function %s to authenticated', function_oid);
    found_rpc := true;
  end loop;

  if not found_rpc then
    raise exception 'The create_customer_order RPC is missing. Apply the customer-account and order migrations first.';
  end if;
end;
$$;

notify pgrst, 'reload schema';
