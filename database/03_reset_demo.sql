-- ============================================================
-- STOCKWISE — RESET ALL INVENTORY DATA (keeps admin accounts).
-- Run this, then 02_seed.sql again to restore the demo data.
-- ============================================================
truncate public.sale_items, public.sales, public.purchase_items, public.purchases,
  public.stock_movements, public.activity_logs, public.products, public.suppliers, public.categories
  restart identity cascade;
select setval('public.supplier_code_seq', 1, false);
