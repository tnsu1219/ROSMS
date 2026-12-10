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
14. `202611300001_product_images.sql`
15. `202611300002_sale_price_overrides.sql`
16. `202611300003_quick_sale_products.sql`
17. `202611300004_product_archive.sql`
18. `202611300005_permanent_product_delete.sql`
19. `202612010001_admin_void_sales.sql`
20. `202612010002_admin_permanent_sale_delete.sql`
21. `202612010003_public_customer_storefront.sql`
22. `202612030001_customer_preferred_branch.sql`
23. `202612030002_product_delete_preserve_history.sql`
24. `202612050001_product_branch_stock_allocation.sql`
25. `202612050002_inventory_transfer_branch_picker.sql`
26. `202612070001_restock_only_stock_adjustments.sql`
27. `202612070002_branch_sale_stock_scope.sql`
28. `202612070003_branch_inventory_visibility.sql`
29. `202612070004_storefront_contact_details.sql`
30. `202612070005_customer_portal_profile_store_details.sql`
31. `202612080001_direct_inventory_transfers.sql`
32. `202612090001_customer_payment_proofs.sql`
33. `202612090002_customer_portal_profile_execute_grant.sql`
34. `202612090003_customer_order_visibility_repair.sql`
35. `202612090004_customer_order_rpc_rls_repair.sql`
36. `202612100001_customer_portal_order_history.sql`
37. `202612100002_customer_order_staff_visibility_repair.sql`
38. `202612100003_customer_payment_reference_ambiguity_fix.sql`
39. `202612100004_direct_inventory_transfer_serial_ambiguity_fix.sql`

Apply the migrations in order to the same Supabase project used by the
frontend. If **Add User** reports that Supabase could not create a staff
account because the Auth trigger failed, apply all missing migrations through
`202611270001_staff_invitation_trigger_lockdown.sql` and redeploy the current `team-members` Edge Function.
The function uses a one-use invitation token and supports both trigger-created
profiles and its own profile-insert fallback.

The manual-customer-payment-review migration adds per-organization Telebirr
and CBE Birr transfer details, customer-submitted transaction references, and
branch-staff payment review. This is a manual transfer workflow, not an
automatic payment gateway. Staff must verify each transfer in the provider
account before completing the order; the database prevents unverified transfer
orders from becoming sales.

The customer-profile repair migrations add secured database functions that
link or create the signed-in customer's profile for the selected organization
and return the profile and its store details directly to the portal. They do
not require a verified email or a redeployment of the `team-members` Edge
Function for customer profile repair.

The product-image migration creates a public catalog-image bucket with
organization-scoped upload, update, and delete policies for administrators and
managers. Product images must be JPEG, PNG, or WebP and are limited to 5 MB.
Public read access is intentional so customers can view catalog photos without
exposing private storage or account data.

The sale-price migration lets branch cashiers enter the actual sold price for
each registered product in the POS. Inventory and product cost still come from
the catalog, so each completed sale deducts branch stock and calculates its
actual gross profit. The Sales page summarizes transactions, units, sales
totals, and gross profit for the selected branch and date. Older callers that
do not send a sold price continue to use the catalog price.

The quick-sale-products migration adds an atomic POS action for cashiers,
managers, and administrators to register a new phone with its specifications,
cost, sold price, stock on hand, and quantity sold. The phone is added to the
organization catalog with opening stock assigned to the selected branch, and
the sale is recorded in the same transaction. If validation or sale recording
fails, neither the product nor stock changes are saved. Apply this migration
after `202611300002_sale_price_overrides.sql`.

The product-archive migration gives administrators a secured way to remove a
product from the active catalog without deleting it. Historical sales and
inventory records remain intact, and archived products cannot be sold again.

The permanent-product-delete migration adds an administrator-only delete
action for unused products. The product-delete-history migration updates that
action so administrators can permanently remove products with current stock
and completed historical records. It removes live stock, logs that removal,
and preserves sales, customer-order, inventory-movement, transfer, and serial
history with product-name snapshots. Products in open customer orders,
incomplete transfers, or with reserved/in-transit serials must be resolved
before deletion.

The admin-void-sales migration adds an administrator-only action to void a
completed sale without deleting its history. It restores the sold quantities
to the original branch, records compensating stock movements, excludes the
voided sale from completed-sale totals, and marks linked completed customer
orders as cancelled with a refund required.

The admin-permanent-sale-delete migration adds an administrator-only action to
permanently remove completed or voided sales. Deleting a completed sale restores
its stock and records compensating stock movements; deleting an already-voided
sale does not restore stock again. Linked completed customer orders are
cancelled with a refund required before the sale and its item rows are deleted.

The public-customer-storefront migration adds a read-only, store-scoped catalog
for guests. It exposes active branches and products, selling prices, product
specifications, public product photos, and branch stock only; internal costs,
customer data, sales, and inventory movements remain private. Customers still
need an account to submit an order request, and the existing branch order
workflow continues to validate current stock and record the request for staff
review.

The product-branch-stock-allocation migration lets administrators and branch
managers enter opening quantities for each branch when registering a product.
All branch inventory records are created together, and each positive opening
balance is recorded as a stock movement. Sales continue to deduct only from
the branch where the sale is completed.

The Inventory page's **Transfer stock** action uses an atomic direct-transfer
function from `202612080001_direct_inventory_transfers.sql`. It validates
source-branch stock and moves the requested quantity to the destination in one
database transaction, recording both stock movements and a completed transfer.
No approval or separate receipt step is required. Serialized phones require
their individual serial number or IMEI to be selected and are reassigned to the
destination branch in the same transaction. The
`202612050002_inventory_transfer_branch_picker.sql` migration securely lists
active destination branches for branch managers and inventory officers;
administrators can use their loaded organization branch list without it.
`202612070003_branch_inventory_visibility.sql` enables staff to view all branch
balances; administrators have a direct-query fallback if it is not applied.

The restock-only stock-adjustments migration blocks manual stock reductions and
direct client writes to inventory. Stock is reduced by a sale or moved between
branches through the secured direct-transfer function.

The branch-sale-stock-scope migration validates each product's total cart
quantity against inventory at the selected branch and explicitly deducts only
that branch's stock in the seller's organization. It also records sale
movements against that same branch.

The branch-inventory-visibility migration adds a staff-only, organization-scoped
inventory summary for all active branches. Branch dashboards can show their
own balance alongside the organization total and each branch's balance.

The customer-payment-proofs migration adds private, order-scoped screenshot
uploads for manual Telebirr and CBE Birr transfers. Customers submit the
transaction reference and screenshot after the branch confirms the order;
authorized branch staff review both before completing it. This does not
integrate or redirect to a live payment gateway.

The storefront-contact-details migration adds optional public email and phone
fields to organization settings. Administrators configure these in Settings,
and customers can use the links on the storefront Contact page.

The customer-portal-profile-store-details migration restores organization,
currency, payment-account, and preferred-branch fields on the customer profile
RPC. Apply it after the customer preferred-branch migration; it prevents that
migration's RPC replacement from removing fields required by the customer
storefront.

The customer-portal-profile-execute-grant migration restores execution access
for signed-in customers while keeping the profile RPC unavailable to anonymous
users and `PUBLIC`. Apply it if the portal reports permission denied for
`get_customer_portal_profile`.

The customer-order-visibility-repair migration restores authenticated read
access for customers to their own orders and items, and for authorized staff to
orders at accessible active branches. Apply it to the same Supabase project used
by both the customer storefront and staff dashboard if a successful order
submission is missing from either order history.

The customer-order-RPC-RLS-repair migration restores the `postgres` owner on
the security-definer customer order RPC, allowing its validated transaction to
write order and item rows without granting customers direct table-insert access.
Apply it if order submission fails with a row-level security error.

The customer-portal-order-history migration adds a signed-in-customer-only
function to load that customer's orders and line items. The portal uses it
instead of relying on direct order-table reads, so a successful order remains
visible even when the project's customer-order read policies are stale.

The customer-order-staff-visibility-repair migration restores the signed-in
customer identity helpers and the row-level security policies required for
customers and authorized staff to read their own orders and accessible branch
orders. Apply it if the order tables have RLS enabled but no customer/staff
read policies.

The customer-payment-reference-ambiguity-fix migration renames the local
customer identity variable in the payment-reference RPC to prevent an
ambiguous-column error during transfer payment submission.

The direct-inventory-transfer-serial-ambiguity-fix migration removes the
ambiguous `serial_id` reference in the secured stock-transfer RPC. Apply it if
a product transfer fails with `column reference "serial_id" is ambiguous`.

The customer-payment-reference-ambiguity-fix migration updates the payment
reference submission RPC to use an unambiguous customer identity variable.
Apply it if customers see `column reference "customer_id" is ambiguous` while
submitting a Telebirr or CBE Birr payment reference.
