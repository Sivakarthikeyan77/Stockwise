# StockWise 2.0 — implementation status

This archive is an incremental upgrade over the supplied StockWise project. Existing routes and inventory workflows are retained.

## Implemented in this archive

- **Conversational AI greeting:** `hi` / `hello` receives a normal greeting. Existing assistant answers remain rule-based and use loaded shop data; no hosted LLM is connected.
- **Morning briefing:** dashboard summary of recorded sales and current stock priorities. Deterministic and data-backed, not a trained predictive model.
- **Notification centre:** header bell combines low/out-of-stock warnings with recent activity, unread count, mark-read / mark-all-read, and 30-second source refresh. Read state is browser-local.
- **Currency conversion:** fetches a reference rate from `open.er-api.com`, converts product prices and historical sale/purchase ledger amounts through a Postgres function, and stores original transaction currency/amount plus conversion metadata and audit logs. Demo mode converts sample data in memory.
- **Local-first backup:** verified JSON backup with SHA-256 checksum, IndexedDB persistence, read-back verification, and downloadable copy.
- **Complete operational export:** new SQL RPC exports all operational rows, including all transaction line items and full movement/activity history (not just the dashboard's limited recent rows).
- **CSV exports:** separate CSV downloads for categories, suppliers, products, purchases, purchase items, sales, sale items, stock movements and activity logs.
- **Safe operational reset:** requires a verified full local backup first; database reset runs as one PostgreSQL function. Products, categories, suppliers, purchases, sales, transaction items, stock movements and activity logs are cleared. Admin/auth credentials, shop settings and currency conversion audit history are preserved.
- **Verified restore:** uploaded JSON backups are checksum-verified and previewed before action. Restore first creates and verifies a backup of the current database, then atomically replaces operational data. Admin login and current shop settings remain untouched.
- **Demo mode reset:** resets sample data to its original demo dataset; it does not affect a Supabase database.

## Required setup

1. Keep your existing `.env.local` private. It is intentionally excluded from this archive. Configure it with your own Supabase URL and publishable key.
2. In Supabase SQL Editor, run scripts in order: `database/01_schema.sql`, `database/04_currency_conversion.sql`, then **`database/05_safe_backup_reset_restore.sql`**. Do not use the reset/restore controls against a live database until the migration has completed successfully.
3. Install/run with Bun: `bun install`, then `bun run dev`.
4. Test backup, reset and restore on a disposable Supabase project or database copy before using live shop records.

## Important limitations — not yet implemented

- Invoice photo/PDF/Excel extraction, OCR, confidence review and batch stock import are **not implemented in this archive**.
- The backup is stored in browser IndexedDB and downloaded by the browser. The browser cannot guarantee that the downloaded file was saved to a particular physical folder. Keep an external copy on another drive.
- The reset/restore SQL functions require the recovery migration above and an authenticated admin profile in `public.admins`.
- The supplied original schema still grants broad access to authenticated admins. A hardened Owner / Manager / Restocking / Billing employee role system, staff invitations/termination, attendance/tasks and CEO-only payroll are not implemented. Do not expose this app to staff accounts until dedicated role/RLS hardening is added.
- Dedicated supermarket POS, barcode registry/label printing, thermal printer integration, optional customer profiles/loyalty, supplier scorecards, purchase orders, returns/refunds, expiry tracking, expenses, advanced forecasting/business simulator and full offline POS sync are not implemented.
- Notifications are not yet persistent server-side records or Supabase Realtime/push delivery. Current read state is browser-local.
- No hosted LLM, secure AI server function, OCR provider, or trained forecasting model is connected. The current AI remains rule-based.

## Safety notes

- The reset and restore functions are transactional PostgreSQL functions. The client only invokes reset after the full JSON backup has been written to IndexedDB, read back and checksum-verified.
- CSV exports are generated before reset/restore as additional human-readable copies. The canonical restore file is the verified JSON backup.
- The application cannot verify that the browser completed a download to disk; IndexedDB read-back verification is the enforced precondition.
- The JSON backup is not encrypted. Protect downloaded backups because they contain shop and transaction data.
- Currency rates are provider reference rates, not guaranteed bank settlement rates.
