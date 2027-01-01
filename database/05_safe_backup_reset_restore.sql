-- STOCKWISE 2.0 — complete operational backup, safe reset and restore
-- Run after 01_schema.sql and 04_currency_conversion.sql in Supabase SQL Editor.
-- Admin account and shop settings are intentionally excluded from destructive operations.

create or replace function public.export_stockwise_operational_backup()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.admins where id = auth.uid()) then
    raise exception 'Administrator access required';
  end if;

  return jsonb_build_object(
    'inventory', jsonb_build_object(
      'categories', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from public.categories x), '[]'::jsonb),
      'suppliers', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from public.suppliers x), '[]'::jsonb),
      'products', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from public.products x), '[]'::jsonb),
      'purchases', coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('purchase_items', coalesce((select jsonb_agg(to_jsonb(pi) order by pi.id) from public.purchase_items pi where pi.purchase_id = x.id), '[]'::jsonb)) order by x.created_at, x.id) from public.purchases x), '[]'::jsonb),
      'purchase_items', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.purchase_items x), '[]'::jsonb),
      'sales', coalesce((select jsonb_agg(to_jsonb(x) || jsonb_build_object('sale_items', coalesce((select jsonb_agg(to_jsonb(si) order by si.id) from public.sale_items si where si.sale_id = x.id), '[]'::jsonb)) order by x.created_at, x.id) from public.sales x), '[]'::jsonb),
      'sale_items', coalesce((select jsonb_agg(to_jsonb(x) order by x.id) from public.sale_items x), '[]'::jsonb),
      'movements', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from public.stock_movements x), '[]'::jsonb),
      'activity', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at, x.id) from public.activity_logs x), '[]'::jsonb)
    ),
    'settings', (select to_jsonb(s) from public.settings s where s.id = 1)
  );
end;
$$;

create or replace function public.reset_stockwise_operational_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.admins where id = auth.uid()) then
    raise exception 'Administrator access required';
  end if;

  -- Delete children before parents. Keep admins, auth.users, settings and currency audit history.
  delete from public.sale_items;
  delete from public.sales;
  delete from public.purchase_items;
  delete from public.purchases;
  delete from public.stock_movements;
  delete from public.products;
  delete from public.categories;
  delete from public.suppliers;
  delete from public.activity_logs;

  insert into public.activity_logs(action, entity, details)
  values ('reset', 'system', 'Operational inventory and transaction data reset after verified local backup');
end;
$$;

create or replace function public.restore_stockwise_operational_backup(p_backup jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inventory jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.admins where id = auth.uid()) then
    raise exception 'Administrator access required';
  end if;
  if p_backup is null or p_backup->>'app' <> 'StockWise' or p_backup->>'schemaVersion' <> '2' then
    raise exception 'Unsupported backup. Please use a newly created StockWise 2.0 backup.';
  end if;
  v_inventory := p_backup #> '{data,inventory}';
  if v_inventory is null or jsonb_typeof(v_inventory->'categories') <> 'array'
    or jsonb_typeof(v_inventory->'suppliers') <> 'array'
    or jsonb_typeof(v_inventory->'products') <> 'array'
    or jsonb_typeof(v_inventory->'purchases') <> 'array'
    or jsonb_typeof(v_inventory->'purchase_items') <> 'array'
    or jsonb_typeof(v_inventory->'sales') <> 'array'
    or jsonb_typeof(v_inventory->'sale_items') <> 'array'
    or jsonb_typeof(v_inventory->'movements') <> 'array'
    or jsonb_typeof(v_inventory->'activity') <> 'array' then
    raise exception 'Backup is incomplete. No data was changed.';
  end if;

  -- Replace operational data only. Settings and administrator credentials remain untouched.
  delete from public.sale_items;
  delete from public.sales;
  delete from public.purchase_items;
  delete from public.purchases;
  delete from public.stock_movements;
  delete from public.products;
  delete from public.categories;
  delete from public.suppliers;
  delete from public.activity_logs;

  insert into public.categories select (jsonb_populate_record(null::public.categories, value)).*
    from jsonb_array_elements(v_inventory->'categories');
  insert into public.suppliers select (jsonb_populate_record(null::public.suppliers, value)).*
    from jsonb_array_elements(v_inventory->'suppliers');
  insert into public.products select (jsonb_populate_record(null::public.products, value)).*
    from jsonb_array_elements(v_inventory->'products');

  -- Product insert triggers create opening movements/activity rows; replace those with the backup copies.
  delete from public.stock_movements;
  delete from public.activity_logs;

  insert into public.purchases select (jsonb_populate_record(null::public.purchases, value)).*
    from jsonb_array_elements(v_inventory->'purchases');
  insert into public.purchase_items select (jsonb_populate_record(null::public.purchase_items, value)).*
    from jsonb_array_elements(v_inventory->'purchase_items');
  insert into public.sales select (jsonb_populate_record(null::public.sales, value)).*
    from jsonb_array_elements(v_inventory->'sales');
  insert into public.sale_items select (jsonb_populate_record(null::public.sale_items, value)).*
    from jsonb_array_elements(v_inventory->'sale_items');
  insert into public.stock_movements select (jsonb_populate_record(null::public.stock_movements, value)).*
    from jsonb_array_elements(v_inventory->'movements');
  insert into public.activity_logs select (jsonb_populate_record(null::public.activity_logs, value)).*
    from jsonb_array_elements(v_inventory->'activity');

  perform setval('public.supplier_code_seq', greatest(coalesce((select max(substring(code from '^SUP-([0-9]+)$')::bigint) from public.suppliers where code ~ '^SUP-[0-9]+$'), 1), 1), true);

  insert into public.activity_logs(action, entity, details)
  values ('restored', 'system', 'Operational data restored from a verified StockWise backup');
end;
$$;

grant execute on function public.export_stockwise_operational_backup() to authenticated;
grant execute on function public.reset_stockwise_operational_data() to authenticated;
grant execute on function public.restore_stockwise_operational_backup(jsonb) to authenticated;
revoke execute on function public.export_stockwise_operational_backup() from anon, public;
revoke execute on function public.reset_stockwise_operational_data() from anon, public;
revoke execute on function public.restore_stockwise_operational_backup(jsonb) from anon, public;
