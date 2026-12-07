alter table public.organizations
  add column if not exists storefront_email text,
  add column if not exists storefront_phone text;

notify pgrst, 'reload schema';
