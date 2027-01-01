# StockWise

Inventory management and business intelligence application for a stationery shop.

## Stack

- React 19 + TypeScript
- TanStack Start / Router
- Supabase Auth + PostgreSQL
- Tailwind CSS
- TanStack Query

## Run locally

1. Install Node.js 22 or later.
2. Copy `.env.example` to `.env.local`.
3. Add your Supabase project URL and publishable (anon) key to `.env.local`.
4. Install dependencies: `bun install`.
5. Start development: `bun run dev`.
6. Production build: `bun run build`.
7. Tests: `bun run test`.

If Supabase is not configured, the app uses clearly labelled sample data.

## Database setup

Run `database/01_schema.sql` in Supabase SQL Editor. `database/02_seed.sql` adds example stationery-shop data. The reset demo script is separate and should only be used for a demo database.

For StockWise 2.0 live base-currency conversion, also run `database/04_currency_conversion.sql` after the original schema. Review `STOCKWISE_2_IMPLEMENTATION_STATUS.md` before applying it to a live database.

## Secrets

Never commit `.env.local`, a Supabase service-role key, or third-party AI/OCR API keys. Only the Supabase publishable key belongs in the browser environment.

## Upgrade status

See `STOCKWISE_2_IMPLEMENTATION_STATUS.md` and `STOCKWISE_3_IMPLEMENTATION_STATUS.md` for implemented changes, setup requirements, and remaining limitations.


## StockWise 2.0 recovery migration

After the original schema and currency migration, run `database/05_safe_backup_reset_restore.sql` in Supabase SQL Editor to enable complete operational backups, verified restore and safe reset. Read `STOCKWISE_2_IMPLEMENTATION_STATUS.md` for exact scope and limitations.


## StockWise role portals, OCR and Bill Mate POS upgrade

This upgrade adds four role-specific workspaces (Owner/Admin, Manager, Restocking Employee, Billing Employee), a role-aware navigation guard, image/scanned-PDF OCR plus PDF, DOCX, XLSX/XLS, CSV and TXT invoice intake on the StockWise AI page, barcode fields and a dedicated Bill Mate POS with keyboard-wedge and optional camera scanning.

### Additional setup

1. Apply `database/07_portals_barcode_security.sql` **after** `01_schema.sql`, `04_currency_conversion.sql`, and `05_safe_backup_reset_restore.sql`. Back up the database first and test the migration on a staging project.
2. Run `bun install` (this project already includes `bun.lock`) to install the dependencies declared in `package.json`, including `tesseract.js`, `pdfjs-dist`, `mammoth` and `xlsx`. Start the app with `bun run dev`. Tesseract worker and English language data are downloaded by the browser when OCR is first used, so image/scanned-PDF OCR needs an internet connection.
3. The earliest existing administrator profile is assigned Owner; other existing profiles and new authenticated accounts default to Billing Employee. Owner/Manager portals can view the employee roster and assign roles to existing Supabase Auth accounts. Invitations and permanent account removal are not built into the app; use Supabase Auth administration for those actions.
4. Bill Mate supports USB/Bluetooth keyboard-wedge scanners that type the barcode and send Enter. It also offers optional camera scanning through the browser's native `BarcodeDetector` API where supported; camera access requires HTTPS or localhost and browser permission. Register each product barcode in Products before scanning it at checkout.
6. Image and scanned-PDF OCR use browser-side English character recognition, not a hosted generative AI model. Digital PDFs, DOCX, XLSX/XLS, CSV and TXT are read with format-specific parsers. Legacy `.doc` Word files are not supported; save them as `.docx`. The intake uses conservative deterministic row parsing/product matching; every row must be reviewed and approved before posting. Test with your actual supplier invoice layouts before relying on extracted quantities/prices.

7. For invoice intake, CSV/XLSX rows are mapped by column headers (product/item, SKU/barcode, quantity and unit purchase price) so tax, discount and line-total columns are not treated as the unit cost. Unmatched purchase rows are shown as new catalogue items; enter a selling price during review, then approval creates the product with zero opening stock and the purchase transaction adds the received quantity. Apply `database/09_restocking_new_catalogue_items.sql` after `database/08_registration_approval_workflow.sql` to allow Restocking Employees to create new catalogue entries; existing product editing/deletion remains Owner/Manager-only.

### Role security note

The migration adds RLS role policies and Owner-checked wrappers for purchase/sale posting, backup/restore/reset and currency changes. Validate the migration against a staging Supabase project with one account per role before production use. The current schema does not implement column-level isolation for every financial field, so do not treat this as a completed independent security audit.


## Registration and employee approval workflow (3.1)

1. Apply `database/08_registration_approval_workflow.sql` after migrations `01` through `07`. This adds requested roles, email-verification state, pending approval, approval/rejection RPCs and employee suspension. Existing role assignments are preserved as approved; new registrations are pending by default.
2. In Supabase Authentication settings, enable email confirmations and configure your production SMTP provider and redirect URLs. In Supabase Auth password policy, set a 12-character minimum and the strongest available character-class requirement so the rule is enforced server-side too. The app's registration form asks for the requested portal, full name, email and a strong password. Its password checker requires 12+ characters, uppercase and lowercase letters, a number and a symbol.
3. Deploy the Edge Function in `supabase/functions/invite-employee` as `invite-employee` (for example, `supabase functions deploy invite-employee`). Configure its server-side secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` using the Supabase dashboard/CLI secrets interface. Never put the service-role key in `.env` variables prefixed with `VITE_` or in frontend code.
4. The CEO/Owner can invite and approve Managers, Billing Employees and Restocking Employees. An approved Manager can invite and approve only Billing and Restocking Employees. All invitees must verify their email before their request can be approved.
5. Removing an employee suspends portal access while preserving their sales, purchases and audit history. Permanent Auth-user deletion is intentionally not offered in the browser.

The CEO/Owner account must be established securely as the existing trusted owner account; public registration cannot request CEO authority. Test email delivery, confirmation, approval, rejection, role restrictions and suspended-account access in a separate Supabase project before using real shop data.

## StockWise 4.0 advanced operations

Apply `database/10_advanced_operations.sql` in the Supabase SQL Editor after the existing schema, portal-security and registration-approval migrations (01, 07 and 08). This migration adds customer records, batch/expiry tracking, returns, physical stock counts, alternate product units, business expense tracking, discount-aware billing and the associated role-checked database functions. The app includes the Operations Centre for batch expiry, customer/supplier returns, stock reconciliation, unit conversions, barcode labels, sales comparisons, gross-profit and net-profit reporting (including recorded operating expenses), restock forecasts and audit history.

Expiry classification is an automatic **name/category rules engine**, not a trained AI model. It flags food/dairy, medicines/pharmacy, cosmetics/personal-care and consumable categories. Expiry dates are required during purchase intake for flagged products; ordinary stationery does not require them. Adding a dated batch manually in Operations opts that product into expiry enforcement. Sales from expiry-sensitive products are allocated against unexpired batches (earliest expiry first); sales are blocked when sufficient unexpired batch stock is unavailable.

Bill Mate supports customer lookup by name or phone, duplicate phone prevention, editable quantities, base-unit conversions, percentage/fixed discounts with role limits, GST-aware receipt detail and shop contact information. Product barcode labels are Code 39; configure the scanner to read Code 39 when using labels generated from SKU values.

The migration must be applied to the actual Supabase project before the new live-database operations can be used. Demo mode uses local browser storage for the newly added operational records. Rule-based forecasting uses recorded sales history and is not a machine-learning prediction.
