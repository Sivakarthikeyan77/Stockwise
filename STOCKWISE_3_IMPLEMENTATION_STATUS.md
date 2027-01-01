# StockWise 3.0 — implementation status

This is an incremental source upgrade over the uploaded StockWise 2.0 Recovery Upgrade archive. The original archive is not modified.

## Added in this build

### Four role workspaces
- Owner/Admin, Manager, Restocking Employee and Billing Employee role definitions.
- Role-specific portal landing page, navigation and visual accent.
- Demo-mode portal preview selector for all four roles.
- Live role lookup from `public.user_roles` and a route access guard.
- Owner/Manager role assignment UI for an existing Supabase Auth user UUID.
- New live accounts default to Billing Employee. Existing admin profiles are migrated with the earliest existing admin as the initial Owner; other existing admin profiles default to Billing Employee.
- Role-specific data loading so the Billing portal does not request supplier or purchase datasets, and the Restocking portal does not request sales datasets.

### OCR and multi-format document intake in StockWise AI
- Upload up to 10 files per batch (15 MB maximum per file): JPG/JPEG, PNG, WEBP, BMP, PDF, DOCX, XLSX, XLS, CSV and TXT.
- Browser-side English OCR through the existing `tesseract.js` engine for images and scanned PDF pages, with progress display.
- Digital PDFs use embedded text extraction; scanned PDF pages are rendered and passed through the same OCR engine.
- DOCX text and tables are extracted with Mammoth; XLSX/XLS sheets are converted to structured CSV text with SheetJS; CSV/TXT are read directly.
- Editable recognized text and deterministic first-pass line extraction.
- Candidate matching against registered barcode, SKU and product name.
- Editable invoice reference/date/supplier, product mapping, quantity and unit cost/price.
- All rows must be matched or removed and validated before approval.
- Purchase documents call the existing atomic purchase workflow; sales documents call the existing atomic sale workflow. Uploading or OCR alone never changes stock.

### Bill Mate and barcode support
- Product records now support an optional unique barcode.
- Product list search and CSV export include barcode.
- Dedicated Bill Mate POS route.
- USB/Bluetooth keyboard-wedge scanners are supported: scan input types a barcode and sends Enter to add the item.
- SKU and product-name search fallback, cart quantity controls, stock checks and optional customer name.
- Bill completion uses the existing database transaction path; stock is deducted only after successful save.
- Print-friendly receipt window. No payment-status field or payment tracking is introduced.

### Database security migration
- `database/07_portals_barcode_security.sql` adds barcode and user role data, role-specific RLS policies, actor ownership for purchase/sales/movements/activity, role-checked purchase/sale RPC wrappers and Owner-only backup/restore/reset/currency wrappers.
- Manager access excludes the owner dashboard, profit reports, sales history and owner settings in the UI. Billing employees see their own bills only. Restocking employees cannot manually adjust stock or edit products/suppliers through the UI.

## Required setup

1. Back up the Supabase database and test on a staging project first.
2. Run migrations in order: `database/01_schema.sql`, `database/04_currency_conversion.sql`, `database/05_safe_backup_reset_restore.sql`, then `database/07_portals_barcode_security.sql`. Apply `database/02_seed.sql` only if you want demo seed records.
3. Run `bun install` (the project includes `bun.lock`) to install dependencies, then `bun run dev`.
4. The first OCR use downloads the Tesseract worker and English language data in the browser, so OCR needs internet access. No hosted AI/OCR API key is required for this local OCR feature.
5. Existing invited Supabase users can be assigned a role using their Auth user UUID from the Owner/Manager portal. Creating/inviting Auth users is still done in Supabase Auth; the app does not yet send invitations itself.

## Explicit limitations

- OCR intake supports images, scanned and digital PDFs, DOCX, XLSX/XLS, CSV and TXT. Legacy binary Word `.doc` files are not supported; save them as `.docx` first.
- OCR is character recognition plus deterministic parsing/matching, not a hosted generative AI model. The first-pass line parser is intentionally conservative and invoice layouts vary; manually verify every extracted field and match against the original image.
- Supplier, invoice number and invoice date are editable fields; they are not yet reliably auto-extracted from image layouts.
- New product creation from unmatched purchase rows is included in the 3.4 update; unmatched sales rows must still be matched to an existing product.
- Barcode support includes keyboard-wedge scanners and optional native browser camera detection where supported. Label generation and Code 128 label printing are not included.
- Employee invitations, attendance, shifts, task assignment, payroll and advanced workforce monitoring are not included.
- The role migration is a substantial security change and has not been executed against the user's live Supabase project. Test all four roles and transaction paths on staging before production.
- Supabase column-level isolation is not complete for every sensitive financial column. UI/query minimization and RLS are included, but this build is not a completed independent security audit.

## Follow-up hardening started (2026-12-11)
- Corrected the shared top-bar shortcuts so each role only sees actions allowed by its portal: Billing Employee gets a direct New Bill action; Restocking Employee gets purchase receiving only; Manager gets Bill Mate plus operational shortcuts; product and supplier creation remain Owner/Manager only.
- Hid the inventory-alert destination from Billing Employee notifications because that role is not authorized for the alerts route.
- Added `src/test/portal-access.test.ts` to assert the four role route boundaries and landing routes.
- Changed files were syntax-transpiled with the globally available TypeScript transpiler without diagnostics. This is a syntax check only, not a full project type-check or test run.

## Verification performed in this environment

- TypeScript/TSX syntax parse: 102 source/test files parsed with zero syntax diagnostics in the latest pass.
- Invoice parser smoke test: known product matched; unknown product remained unmatched for manual review.
- ZIP packaging/integrity will be checked after archive creation.
- Full TypeScript type-check, Vite production build and Vitest suite were **not run** because project dependencies were not installed and the package registry was unreachable in this environment.
- Supabase SQL migration and live role/RPC/RLS tests were **not run** because no project credentials/database connection were provided.

## Follow-up hardening — portal workspaces and OCR parsing (2026-12-11)

- Reworked the portal landing page into four role-specific workspaces: Owner business control centre, Manager operations workspace, Restocking receiving workflow, and Billing Bill Mate desk. Each now has its own KPI set, task layout and relevant actions.
- Portal currency summaries now use the configured shop currency, and the billing daily summary uses the device's local date.
- Global search now hides product/supplier destinations that the current role cannot open. Quick Add is available to all roles and exposes only actions permitted by that role (including direct New Bill for billing staff and receiving-only quick add for restocking staff).
- Reworked invoice line parsing to avoid treating embedded digits in product names (for example A4) as numeric columns, skip common invoice summary rows, recognise comma-grouped prices, and use a unit rate when quantity × rate matches a trailing line total. Product matching remains conservative; unknown rows stay unmatched for manual review.
- Expanded parser tests for numeric barcodes, A4 product names, grouped amounts, summary/footer rows and qty/rate/line-total layouts.
- Changed files passed TypeScript syntax transpilation. Runtime parser smoke checks covered eight representative line formats, including CSV rows. Full Vitest/build/type-check remains unavailable because this recovered project has no `node_modules`; the earlier full type-check attempt also reported missing `vite/client` and `vitest/globals` type packages.
- Added a live employee-access roster for Owner/Manager portals. It lists existing Supabase accounts and supports role changes within the database-enforced authority boundaries; owner accounts and manager-protected accounts are locked where appropriate. The interface explicitly distinguishes portal assignment from hiring/inviting or permanent account removal, which still requires a secured server-side Supabase Auth function.
- AppShell Quick Add is now visible to restocking and billing staff with role-scoped actions; global search no longer sends billing staff to product/supplier pages they cannot access.

- Added CSV/TXT direct file reading to the AI document intake alongside invoice-image OCR; PDF, Excel and Word extraction has now been added in the document-reader module.
- Added an optional live camera barcode scanner to Bill Mate using the browser's native `BarcodeDetector` API. It requests the rear camera, stops the media stream when closed or after a scan, and reports unsupported-browser/permission cases. Existing USB/Bluetooth keyboard-wedge scanner input remains the reliable fallback. Camera scanning requires a supported browser and HTTPS or localhost; it has not been runtime-tested in this environment.


## Registration and approval workflow update (2026-12-11)

- Added registration mode to the sign-in screen with requested portal selection, full name, email, password-strength checks and Supabase sign-up metadata.
- Added migration `08_registration_approval_workflow.sql`: new accounts begin pending, email verification is required, managers can approve only Billing/Restocking employees, and only the CEO/Owner can approve Managers. Backend RPCs enforce the hierarchy.
- Added a pending/suspended account gate to authenticated routes; a missing role or unapplied approval migration fails closed rather than defaulting to Billing access.
- Added manager/owner invite UI and a Supabase Edge Function source that uses the server-side service role key, never the browser. Deployment and SMTP configuration are required.
- Added employee access suspension/restoration while preserving historical transactions.
- Full build and live Supabase workflow tests still require project dependencies and a configured Supabase test project.


## Multi-format OCR/document reader update (2026-12-11)

- Added `src/lib/document-reader.ts` to preserve the existing Tesseract image OCR and extend it to scanned PDFs page by page.
- Digital PDF pages extract embedded text first; pages without meaningful text are rendered and OCR-processed.
- Added DOCX text/table extraction (Mammoth) and XLSX/XLS worksheet extraction (SheetJS). CSV/TXT direct reading remains supported.
- The existing editable recognized-text area, conservative row parser, manual product matching, and explicit review/approval gate are unchanged. No file upload or extraction directly changes stock.
- Added `pdfjs-dist`, `mammoth`, and `xlsx` to `package.json`. Run `bun install` to resolve these packages before starting/building the app.
- Runtime extraction, full type-check, production build and Vitest suite could not be run in this environment because package installation timed out and dependencies are not present. These formats are implemented in source but still require installation and real sample-file testing before being called production-verified.


## StockWise 3.4 — OCR import correction and UI completion pass (2026-12-11)

- Fixed CSV/XLSX intake to map invoice columns by header instead of flattening a table into OCR-like text. Quantity, unit purchase price, explicit selling price, SKU and barcode are handled independently; tax, discount and line-total columns are not mistaken for unit cost.
- Added parser tests for structured spreadsheet rows, including a sample row with tax and discount fields. The normalized CSV mapping + parser smoke test passed against a representative purchase row.
- Unmatched purchase rows can now become new catalogue products after human review. SKU is imported or generated, barcode is retained, selling price is required for a new product, and the product starts at zero stock; only the approved purchase transaction adds the received quantity. Unmatched sales rows remain blocked until matched.
- Added `database/09_restocking_new_catalogue_items.sql`, which permits approved Restocking Employees to insert new catalogue entries while preserving Owner/Manager-only update and delete policies. Apply it after the registration/approval migration.
- Replaced the split-screen sign-in with a centered NEXUS-inspired login/register card, responsive header, animated feature ticker, and reduced-motion support.
- Added full semantic accent palettes for Manager (Royal Blue), Billing (Emerald) and Restocking (Amber), in light and dark modes; Owner keeps the existing cyan theme. Portal workspaces retain their distinct role-specific KPI and action layouts.
- Changed setup instructions to use Bun (`bun install`, `bun run dev`) because the project already contains `bun.lock`.
- Validation: TypeScript/TSX syntax transpilation passed for all changed files; a direct CSV-header mapping + parser smoke test passed. Full type-check/build/Vitest were not run because dependency installation timed out and Bun is not installed in this execution environment. The SQL migration and live Supabase RLS flow still require testing against the user's project.
