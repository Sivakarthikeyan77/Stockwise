-- Allow approved restocking employees to create catalogue entries for genuinely new supplier items.
-- Existing product edits and deletes remain owner/manager-only.
drop policy if exists products_insert_ops on public.products;
create policy products_insert_ops on public.products for insert to authenticated
with check (public.current_stockwise_role() in ('owner','manager','restocking_employee'));
