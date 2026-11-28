# Database

The SQL migrations are in [migrations/](migrations/).

Apply these files in filename order in the Supabase SQL Editor or through the Supabase CLI:

1. `202611170001_initial_schema.sql`
2. `202611180001_inventory_foundations.sql`
3. `202611180002_admin_bootstrap.sql`
4. `202611200001_team_invitations.sql`
5. `202611200002_product_catalog_details.sql`
6. `202611210001_customer_accounts_and_orders.sql`
7. `202611260001_payment_methods.sql`
8. `202611260002_customer_signup_repair.sql`
9. `202611270001_staff_invitation_trigger_lockdown.sql`
10. `202611270002_manual_customer_payment_review.sql`
11. `202611280001_customer_profile_repair.sql`
12. `202611280002_customer_portal_profile.sql`
13. `202611280003_customer_portal_store_details.sql`

Apply the migrations in order to the same Supabase project used by the
frontend. If **Add User** reports that Supabase could not create a staff
account because the Auth trigger failed, apply all missing migrations through
the final migration above and redeploy the current `team-members` Edge Function.
The function uses a one-use invitation token and supports both trigger-created
profiles and its own profile-insert fallback.

The final migration adds per-organization Telebirr and CBE Birr transfer
details, customer-submitted transaction references, and branch-staff payment
review. This is a manual transfer workflow, not an automatic payment gateway.
Staff must verify each transfer in the provider account before completing the
order; the database prevents unverified transfer orders from becoming sales.

The customer-profile repair migrations add secured database functions that
link or create the signed-in customer's profile for the selected organization
and return the profile and its store details directly to the portal. They do
not require a verified email or a redeployment of the `team-members` Edge
Function for customer profile repair.
