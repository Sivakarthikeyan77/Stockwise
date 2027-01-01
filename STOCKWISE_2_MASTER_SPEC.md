# StockWise 2.0 — Master Product Specification

This document captures the full agreed target scope. Items listed here are requirements, not a claim that every module is already implemented. See `STOCKWISE_2_IMPLEMENTATION_STATUS.md` for the code actually included in this archive.

## Product direction

StockWise is a professional retail / stationery-shop management platform with an intelligent business assistant, supermarket-style checkout, inventory automation, workforce controls, analytics, notifications and local-first recovery.

## Portals and authority

### CEO / Owner
- Full access to every business module, including POS / Bill Mate.
- Owns business configuration, base currency, backup, restore, reset and security settings.
- Full financial analytics, revenue, gross profit, net profit (only when all required cost/expense data exists), expenses, salaries and payroll.
- Full employee management and audit access.

### Manager
- Operational dashboard and business analytics.
- Can hire, deactivate / terminate, assign, supervise and monitor employees, excluding the CEO / Owner account.
- Can view attendance, shifts, assigned tasks, completion and operational performance.
- Can use inventory, purchases, invoice receiving and operational POS functions according to assigned permissions.
- Must not view or modify salary, payroll, CEO-only financial information, account security secrets, shop ownership, or destructive reset settings.

### Restocking employee
- Assigned receiving tasks, invoice intake, product matching, stock receiving and stock alerts.
- No payroll, owner analytics, or unrelated employee records.

### Billing employee
- Dedicated POS and invoice generation, barcode scanning, optional customer lookup, and own shift / bill history.
- No confidential profit, expense, payroll or owner settings.

All permissions must be enforced in backend functions and Supabase RLS, not only by hiding UI elements. Do not create a second CEO or permit managers to alter the CEO account.

## Bill Mate — supermarket POS

- Dedicated full-screen checkout workspace with fast keyboard operation.
- Barcode scanner input supports manufacturer barcodes and StockWise-generated Code 128 labels; retain SKU/product search as fallback.
- Repeated scans increase quantity; unknown barcodes show a clear lookup flow.
- Cart supports quantity edits/removal, product lookup, item/bill discounts with permission limits, tax configuration and clear totals.
- Payment collection and paid/unpaid status are deliberately outside StockWise. The biller only generates and issues the invoice; no payment-status selector, balance due, payment reminders or payment tracking.
- Customer information is optional. Default is a walk-in sale with no customer fields. If the biller chooses, they may link an existing customer or add name/mobile details.
- Generate professional invoice numbers, print-friendly thermal receipts and downloadable PDFs.
- Confirming a sale deducts inventory exactly once, using one atomic server-side transaction with stock locking and oversell protection.
- Cashier identity and timestamp are recorded in the audit trail, but no payment status is stored.

## Inventory, purchases and documents

- Preserve current products, categories, suppliers, purchases, sales and stock-movement workflows.
- AI-assisted invoice intake for camera photos, scans, PDF, Excel and common image files.
- Extract supplier, invoice number/date, product descriptions, quantities, unit costs and tax data.
- Match extracted lines to existing SKUs; flag new products, duplicates, uncertain fields and validation errors.
- Always show an editable preview and require a human confirmation before posting stock.
- Batch invoice intake and duplicate-invoice detection.
- Purchase recommendations based on sales velocity, lead time, minimum stock and supplier history.
- Supplier scorecards: delivery reliability, price changes, purchase history and pending orders.
- Returns / exchanges linked to the original sale, with configurable approval limits and audit history.
- Optional batch and expiry tracking for products that need it.

## Customers — optional, internal only

- No customer portal and no forced registration.
- Walk-in billing must work without customer data.
- Optional customer profiles, purchase history, visits, spend, loyalty points and staff-facing lookup.
- Confirm before creating a new profile; detect likely duplicates and protect mobile numbers.
- Loyalty and AI offer suggestions require manager/owner-configured rules and approval.

## Employee management

- Manager and CEO can create employee records, assign roles, set joining details, deactivate/terminate accounts, and assign work.
- Employee monitoring includes attendance, shifts, tasks, completion, operational activity and relevant accuracy measures.
- Never expose salary or payroll fields to Manager or staff; CEO only.
- Termination disables access but preserves historical audit records.
- Employee performance indicators must be contextual and reviewable; AI may flag unusual patterns but must never automatically accuse, punish or terminate an employee.

## StockWise AI 2.0

- Conversational greeting and natural follow-ups; greetings must not trigger unsolicited inventory reports.
- Role-aware answers across inventory, sales, purchasing, suppliers, customer trends and permitted workforce data.
- Business analytics: daily/weekly/monthly sales, product/category performance, fast/slow movers and operational trends.
- Financial analysis: clearly distinguish revenue, COGS, gross profit, expenses and net profit. Never invent missing costs.
- Forecast demand and stockout risk only when sufficient historical data exists; state assumptions and confidence.
- Morning briefing for each role, with role-filtered metrics and actionable priorities.
- Prepare reports, draft purchase orders and suggest actions, but require approval for consequential operations.
- Use specific permission-checked backend functions; never give a language model unrestricted database credentials.
- API keys for any hosted LLM/OCR service stay server-side. The current archive still uses local deterministic rules and does not connect an external model.

## Notifications centre

- Header notification bell with unread count, category, severity, timestamp, read/archived state and deep links.
- Categories: stock, sales/billing exceptions, supplier/purchases, employee/tasks, AI insights, security/audit, backups/imports/system health.
- Critical alerts require acknowledgement; ordinary alerts can be marked read or archived.
- Role-filter every notification. Payroll notifications go only to the CEO.
- Persistent server-side events and Supabase Realtime are the target; current archive has a browser-local notification centre based on stock and recent activity only.

## Local-first backup and reset

- Primary backup stays on the local computer; cloud upload is optional and initiated by the CEO only when needed.
- Maintain multiple dated versions; integrity-check each backup and test restore workflows.
- Support structured JSON plus CSV exports. Protect sensitive customer/employee data; encryption is required before production use.
- Before a complete reset, automatically create and verify a backup. If creation or verification fails, cancel the reset.
- Reset may clear only inventory and transaction data (products, categories, suppliers, purchase/sale records, stock movements and related operational data). Preserve CEO/admin account, login credentials and shop settings.
- Restore must be transactional and previewed before applying. Never overwrite the only good backup.
- Browser IndexedDB and downloads are the current first step; arbitrary folder access, encrypted backups, automatic pre-reset integration and database restore remain future work. A desktop shell or local backup helper may be needed for fully automatic folder backups.

## Currency and accounting

- INR is the default shop base currency.
- Support common ISO currencies and proper locale/decimal formatting.
- Changing base currency must convert numeric product prices and historical purchase/sales ledger values using a fetched reference rate; never merely swap the symbol.
- Display rate source and provider update time; CEO may override rates only with an audit record.
- Preserve each transaction's original currency/amount and the applied conversion rate/time.
- A reference-market feed is not necessarily the exact bank/card settlement rate; label it accordingly.
- All dashboards, invoices, purchase records, inventory valuation and AI analytics must use consistent base-currency values.

## Reliability and release gates

- Atomic sale/purchase/adjustment functions; no negative stock and no double deductions.
- Idempotency keys for invoice imports and sale submission.
- Offline billing queue with conflict-safe sync before it is enabled for real transactions.
- Scheduled backups, restore tests, audit logs, session controls and error reporting.
- Test all roles, all destructive actions, currency conversion, backup verification, stock concurrency, barcode scans and invoice parsing against a staging database before production.
- Preserve existing working features and take a full backup before any schema migration or reset.
