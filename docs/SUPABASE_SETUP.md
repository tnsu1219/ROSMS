# Supabase setup

1. Make sure `VITE_SUPABASE_URL` in `frontend/.env.local` points to the same
   Supabase project whose SQL Editor you are using. For a new project, apply
   every migration in `database/migrations/` in filename order:
   `202611170001_initial_schema.sql`,
   `202611180001_inventory_foundations.sql`,
   `202611180002_admin_bootstrap.sql`,
   `202611200001_team_invitations.sql`,
   `202611200002_product_catalog_details.sql`, and
   `202611210001_customer_accounts_and_orders.sql`,
   `202611260001_payment_methods.sql`,
   `202611260002_customer_signup_repair.sql`,
   `202611270001_staff_invitation_trigger_lockdown.sql`, followed by
   `202611270002_manual_customer_payment_review.sql`, followed by
   `202611280001_customer_profile_repair.sql`, followed by
   `202611280002_customer_portal_profile.sql`, followed by
   `202611280003_customer_portal_store_details.sql`, followed by
   `202611300001_product_images.sql`, followed by
   `202611300002_sale_price_overrides.sql`, followed by
   `202611300003_quick_sale_products.sql`, followed by
   `202611300004_product_archive.sql`, followed by
   `202611300005_permanent_product_delete.sql`,
   `202612010001_admin_void_sales.sql`,
   `202612010002_admin_permanent_sale_delete.sql`,
   `202612010003_public_customer_storefront.sql`,
   `202612030001_customer_preferred_branch.sql`,
   `202612030002_product_delete_preserve_history.sql`,
   `202612050001_product_branch_stock_allocation.sql`,
   `202612050002_inventory_transfer_branch_picker.sql`,
   `202612070001_restock_only_stock_adjustments.sql`, and
   `202612070002_branch_sale_stock_scope.sql`,
   `202612070003_branch_inventory_visibility.sql`,
   `202612070004_storefront_contact_details.sql`, and
   `202612070005_customer_portal_profile_store_details.sql`, followed by
   `202612080001_direct_inventory_transfers.sql`, followed by
   `202612090001_customer_payment_proofs.sql`, followed by
   `202612090002_customer_portal_profile_execute_grant.sql`, followed by
   `202612090003_customer_order_visibility_repair.sql`, followed by
   `202612090004_customer_order_rpc_rls_repair.sql`.
   For an existing project, apply only migrations that have not already run;
   do not rerun earlier migrations blindly. Apply migrations to the project
   used by both the frontend and Edge Function. The
   `202611270001_staff_invitation_trigger_lockdown.sql` migration repairs the
   Auth trigger used by staff creation.
   The manual customer payment migration lets administrators configure
   organization-level Telebirr and CBE Birr receiving accounts in the app's
   Settings page. Customers can submit transfer references, and branch staff
   must verify them before a transfer order can be completed. This is manual
   verification, not a live payment gateway integration.
   The customer-payment-proofs migration lets customers attach a private
   screenshot alongside the transfer reference after the branch confirms the
   order. Authorized branch staff can view both pieces of evidence when
   reviewing payment. It does not create a provider redirect or automatic
   payment verification.
   The product-image migration creates the public `rodas-product-images`
   bucket used for catalog photos. Product images are public so customer
   browsers can display them; uploads, updates, and deletes are restricted to
   administrators and managers in the owning organization. The app accepts
   JPEG, PNG, and WebP files up to 5 MB.
   The sale-price migration lets branch cashiers record the actual unit price
   for each catalog item in the POS. The database continues to use catalog cost
   and branch inventory to calculate gross profit and deduct stock, while the
   Sales page summarizes results for the selected branch and date.
   The quick-sale-products migration lets assigned branch sellers enter a new
   phone's specifications, cost, sold price, stock on hand, and quantity sold
   directly in the POS. Completing the sale creates the catalog product,
   updates branch stock, and records the sale atomically.
   The product-archive migration gives administrators a secure option to
   remove products from the active catalog without erasing their sales or
   inventory history. The Reports page provides a selected-day phone count,
   sale times, sellers, totals, and gross profit and can be printed.
   The product-delete-history migration lets administrators permanently
   remove products and current stock while retaining sales, customer orders,
   inventory movements, transfers, and serial history with product-name
   snapshots. Resolve open customer orders, active transfers, and reserved or
   in-transit serials before deleting a product.
   The product-branch-stock-allocation migration lets administrators and
   branch managers enter the actual opening quantity for each branch when
   registering a product. Sales still deduct stock only from the branch where
   the sale is completed.
   On the Inventory page, **Transfer stock** moves the quantity immediately
   from the source branch to the destination in one database transaction. No
   approval or receive step is needed. Serialized phones move with their
   selected serial numbers or IMEIs. Apply
   `202612050002_inventory_transfer_branch_picker.sql` for the secure
   destination picker used by branch managers and inventory officers;
   administrators can use their loaded branch list without it. Apply
   `202612070003_branch_inventory_visibility.sql` for staff to see stock
   balances across all branches (administrators have a direct-query fallback).
   Apply `202612080001_direct_inventory_transfers.sql` for the atomic,
   immediate transfer action.
   The restock-only stock-adjustments migration removes manual quantity
   reductions and direct client writes to inventory. Transfers move stock
   atomically between the selected source and destination; completed sales
   reduce only their own branch.
   The branch-sale-stock-scope migration validates each cart item's combined
   quantity and ensures the sale deducts inventory and records stock movements
   only for the selected branch.
   The branch-inventory-visibility migration lets signed-in staff see the
   selected branch's quantity, total organization stock, and per-branch stock
   balances for active products.
   The storefront-contact-details migration adds optional public email and
   phone fields to organization settings. Administrators can configure these
   in Settings, and customers can use the links on the storefront Contact page.
   The customer-portal-profile-store-details migration restores the store,
   currency, payment-account, and preferred-branch fields returned by the
   customer profile RPC. Apply it after `202612030001_customer_preferred_branch.sql`.
   The customer-portal-profile-execute-grant migration restores RPC access for
   signed-in customer accounts while continuing to block anonymous access. Run
   it if the portal reports permission denied for
   `get_customer_portal_profile`.
   The customer-order-visibility-repair migration restores read access to a
   customer's own submitted orders and items, and to orders at active branches
   accessible to the signed-in staff member. Apply it to the same Supabase
   project used by the customer storefront and staff dashboard if a successful
   order submission is missing from either order history.
   The customer-order-RPC-RLS-repair migration restores the privileged owner of
   the validated order-creation function without granting customers direct
   insert access to order tables. Apply it if order submission reports a
   row-level security violation.
   The files are in `database/migrations/`, not the Supabase CLI's default
   migration folder. In the dashboard SQL Editor, open each missing file and
   run its full contents in filename order. Deploying the Edge Function does
   not apply database migrations.
   The base migration safely fills in missing workspace columns
   for an existing `public.profiles` table and retains its user rows. Profiles
   that are not already linked to a valid organization and branch are assigned
   their own organization and main branch. Do not drop `profiles` or its users.
   If a previous attempt stopped because `profiles` already existed, run the
   updated base migration again, then run the remaining migrations. If the app
   reports that the bootstrap function is missing from the schema cache after
   applying the migration, run `NOTIFY pgrst, 'reload schema';` in the SQL
   Editor and wait a few seconds.
2. In **Project Settings → API**, copy the Project URL and the publishable key.
   Copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY`.
   The browser app connects through Supabase's HTTPS Auth and Data APIs. Do not
   use the PostgreSQL connection string or database password from the **Connect**
   panel in frontend configuration; the IPv4 add-on is only relevant to direct
   PostgreSQL clients, not this app.
3. Keep Supabase email/password authentication enabled. Set the site URL and
   allowed redirect URLs for your local and deployed app in **Authentication →
   URL Configuration**.
   The interface language selector is available on the sign-in screen and in
   the application header. English and Amharic are supported, and the browser
   remembers the selected language. Dates, numbers, and currency displays use
   the selected language's regional formatting and the organization's currency.
4. Run `cd frontend && npm install && npm run dev`. If there are no existing
   profiles, in Supabase Dashboard open **Authentication → Users → Add user**
   and create the initial administrator with the email and password you want
   to use. The database trigger creates the organization, admin profile, and
   first branch. The pre-login handler confirms the account from that profile
   on first sign-in if needed. If you already had a profile, sign in with that
   existing account instead.
5. Deploy `backend/supabase/functions/team-members/index.ts` as the
   `team-members` Edge Function. Keep gateway JWT verification disabled as
   configured in `backend/supabase/config.toml`; team-management actions validate
   the bearer token and administrator profile themselves. Public customer
   signup validates the selected store and creates a confirmed Auth account.
   The `202611280002_customer_portal_profile.sql` migration repairs or creates
   the signed-in customer's profile directly in the database. The
   `202611280003_customer_portal_store_details.sql` migration returns that
   profile and its store details through one secured RPC, without depending on
   a separate organization lookup. The
   `202612030001_customer_preferred_branch.sql` migration adds the customer's
   preferred pickup branch to that RPC. This migration is an enhancement, not
   a prerequisite for opening the customer portal: without it, the portal uses
   the first active branch. To persist and restore a customer's preference,
   apply the migration and deploy the current `team-members` Edge Function.
   These migrations do not require email verification.
   The pre-login `confirm-login` action only confirms an Auth user linked to an
   existing staff profile or customer record. From the repository root in
   PowerShell, link the same project and deploy:

   ```powershell
   cd backend
   npx supabase@latest login
   npx supabase@latest link --project-ref YOUR_PROJECT_REF
   npx supabase@latest secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY --project-ref YOUR_PROJECT_REF
   npx supabase@latest functions deploy team-members --project-ref YOUR_PROJECT_REF
   ```

   Set the service-role key only as a Supabase Edge Function secret. Never put
   it in frontend code or a `VITE_` variable. In **Add User**, an administrator
   sets the staff member's initial password and active branch. The function
   creates the Auth account using a one-use invitation token. The database
   trigger creates the profile; the function verifies it and creates it only
   when upgrading from a trigger version that leaves profile creation to the
   function. Staff accounts are created with their email pre-confirmed in
   Supabase Auth (`email_confirm: true`), so they can sign in immediately with
   the assigned email and password. Customer signup also pre-confirms the
   account and signs the customer in immediately. Existing staff or customer
   accounts linked to their database profile are auto-confirmed on their next
   sign-in attempt. Email verification links are not required for either flow;
   the password is still required. No global Supabase email-confirmation
   setting change is needed.

6. If Add User reports **“Database error creating new user”** or an Auth
   database-trigger failure, repair the database and function in the same
   Supabase project:
   - Compare **Project Settings → API → Project URL** with `VITE_SUPABASE_URL`.
     They must have the same project reference (the subdomain before
     `.supabase.co`).
   - In that project's SQL Editor, apply any missing migrations in filename
     order through `202611270001_staff_invitation_trigger_lockdown.sql`.
     Do not drop users or profiles, and do not rerun earlier migrations that
     have already been applied.
   - Verify the database trigger using this SQL Editor query. All three columns
     should be `true`:

     ```sql
     select
       to_regclass('public.team_invites') is not null as team_invites_table_exists,
       position(
         'team_invite_token' in
         pg_get_functiondef('public.handle_new_user()'::regprocedure)
       ) > 0 as trigger_checks_invite_token,
       exists (
         select 1
         from pg_catalog.pg_trigger
         where tgrelid = 'auth.users'::regclass
           and not tgisinternal
           and tgfoid = 'public.handle_new_user()'::regprocedure
       ) as auth_user_trigger_is_installed;
     ```

   - From the repository root in PowerShell, authenticate if needed, link the
     CLI to that exact project, and deploy the current function:

     ```powershell
     cd backend
     npx supabase@latest login
     npx supabase@latest link --project-ref YOUR_PROJECT_REF
     npx supabase@latest functions deploy team-members --project-ref YOUR_PROJECT_REF
     ```

     `YOUR_PROJECT_REF` is the subdomain from the Project URL. Ensure the
     `SUPABASE_SERVICE_ROLE_KEY` Edge Function secret is set as described in
     step 5; never place it in frontend configuration.
   - Retry Add User. If it still fails, inspect **Edge Functions →
     team-members → Logs** and **Authentication → Logs** in this same project.
     The detailed error there identifies which deployed component still
     disagrees. The message shown by the app is not proof that local code has
     been deployed.

cThe product catalog migration adds the secure product-creation RPC used by
the admin form. It can generate a SKU when one is not supplied and saves device
details and opening inventory for the selected branch together. The customer
accounts migration adds public customer signup and login, a customer portal for
catalog browsing, purchase history, and branch order requests. Customers select
a business during signup and choose an active branch when requesting an order.
Orders remain requests until branch staff confirms availability; inventory is
not reserved, and payment is handled offline when staff completes the order in
the POS. The resulting sale is linked to the customer's purchase history and
stock is deducted using the normal sale workflow.

The browser uses only the publishable (or legacy anon) key. Row Level Security
and database functions enforce organization and branch access; never put a
service-role/secret key in a `VITE_` variable or browser code. Apply schema
changes through versioned migrations and back up production data before
deploying schema updates.
