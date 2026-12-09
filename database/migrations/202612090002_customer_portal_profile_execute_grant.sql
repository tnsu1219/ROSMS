revoke all on function public.get_customer_portal_profile() from public, anon;
grant execute on function public.get_customer_portal_profile() to authenticated;

notify pgrst, 'reload schema';
