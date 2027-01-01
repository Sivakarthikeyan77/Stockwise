# StockWise 4.0 — implementation notes

## Base preserved
- Started from `StockWise_3.4_AppleMotion_Login.zip`, preserving the current portal, role approval, Bill Mate, OCR, supplier, dashboard and Apple Motion-inspired login design.
- Removed the two requested login taglines without replacing them.
- Added a slowly panning stationery-shop illustration at 42% opacity and two continuous, opposing product-image lanes. Reduced-motion preferences are respected.
- Existing role palette retained: Owner charcoal/cyan, Manager navy/electric blue, Billing forest/emerald, Restocking dark brown/amber.

## Advanced functionality added
- Operations Centre with rolling sales comparison, gross-profit and net-profit summaries, operating-expense entry, and 30-day sales-rate restock estimates.
- Supplier records remain in the existing supplier management page.
- Customer and supplier returns with stock movement records and role-checked RPC.
- Physical stock reconciliation with discrepancy preview, explicit apply action and movement/audit records.
- Product alternate-unit conversions, consumed by Bill Mate so box/pack quantities are converted to base units before stock validation and sale posting.
- Percentage and fixed bill discounts. Billing employee discount cap is 5% of subtotal; Manager/Owner can authorise up to subtotal. Discounts are stored on the sale and printed on the receipt.
- Product GST rate and base unit fields; detailed Bill Mate receipt with shop contact, bill number, date/time, customer name/phone, unit price, quantity, GST rate/amount, line total, subtotal, discount and grand total.
- Customer lookup by name and phone, with duplicate normalized-phone protection.
- Code 39 barcode label printing.
- Batch and expiry register; purchase form and OCR review require batch number and expiry date for products identified as expiry-sensitive. Dated batches opt manually selected products into expiry tracking. Database sale trigger allocates from earliest unexpired batch and blocks sales when available unexpired batch quantity is insufficient.
- Expiry notifications, 500-entry activity query and an audit-trail view.
- Ctrl+K / Cmd+K command palette shortcut.
- Digital PDF text extraction now rebuilds lines using PDF text coordinates; parser now carries wrapped descriptions into numeric invoice rows.

## Database migration
Apply `database/10_advanced_operations.sql` after the existing database schema, portal security and approval migrations. It adds tables, RLS policies, triggers and role-checked RPCs. The actual Supabase project has not been accessed or migrated from this build environment.

## Important accuracy notes
- Expiry detection is a deterministic name/category rules engine, not a trained generative AI model. Unusual product categories still require human review.
- Forecasting is a sales-history rate estimate, not machine-learning prediction.
- Code 39 barcode labels require a scanner configured for Code 39.
- Existing Tesseract OCR and format readers remain browser-side; all OCR-extracted rows still require human review and explicit approval before stock posting.

## Verification
- TypeScript/TSX syntax transpilation completed with zero syntax diagnostics.
- Core inventory, product types, document parser and demo store passed standalone strict TypeScript checking.
- Full application build could not run: `vite` is not installed in this environment, and package installation timed out. UI tests and Supabase integration tests therefore remain unrun; no Supabase credentials/database were available.
