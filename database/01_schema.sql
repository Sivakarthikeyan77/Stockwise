-- ============================================================
-- STOCKWISE — Inventory Intelligence Platform
-- Supabase (PostgreSQL) schema. Run in Supabase → SQL Editor.
-- Safe to re-run: uses IF NOT EXISTS / CREATE OR REPLACE.
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- Shop settings (single row) ----------
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  shop_name text not null default 'Campus Stationery Store',
  contact_email text,
  contact_phone text,
  address text,
  currency text not null default 'INR',
  default_min_stock int not null default 10 check (default_min_stock >= 0),
  updated_at timestamptz not null default now()
);

-- ---------- Admin profiles ----------
create table if not exists public.admins (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  description text,
  created_at timestamptz not null default now()
);

create sequence if not exists public.supplier_code_seq;
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default ('SUP-' || lpad(nextval('public.supplier_code_seq')::text, 3, '0')),
  name text not null check (length(trim(name)) > 0),
  contact_person text,
  phone text,
  email text,
  address text,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  sku text not null unique check (length(trim(sku)) > 0),
  description text,
  category_id uuid references public.categories(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete restrict,
  purchase_price numeric(12,2) not null check (purchase_price >= 0),
  selling_price numeric(12,2) not null check (selling_price >= 0),
  quantity int not null default 0 check (quantity >= 0),   -- never negative
  min_stock int not null default 10 check (min_stock >= 0),
  image_url text,
  last_movement_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_category_idx on public.products(category_id);
create index if not exists products_supplier_idx on public.products(supplier_id);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  supplier_id uuid references public.suppliers(id) on delete set null,
  supplier_name text not null,                -- snapshot
  purchase_date date not null default current_date,
  total numeric(12,2) not null default 0,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists purchases_date_idx on public.purchases(purchase_date);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,                 -- snapshot
  sku text not null,                          -- snapshot
  quantity int not null check (quantity > 0),
  unit_cost numeric(12,2) not null check (unit_cost >= 0),
  line_total numeric(12,2) not null
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  sale_date date not null default current_date,
  total numeric(12,2) not null default 0,
  cost_total numeric(12,2) not null default 0,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists sales_date_idx on public.sales(sale_date);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  sku text not null,
  quantity int not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost numeric(12,2) not null default 0,
  line_total numeric(12,2) not null
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  sku text not null,
  type text not null check (type in ('initial','purchase','sale','adjustment')),
  quantity_change int not null,
  quantity_after int not null,
  reference text,
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_product_idx on public.stock_movements(product_id, created_at desc);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  entity text not null,
  details text,
  created_at timestamptz not null default now()
);

-- ---------- Grants (Data API) ----------
grant select, insert, update, delete on
  public.settings, public.admins, public.categories, public.suppliers, public.products,
  public.purchases, public.purchase_items, public.sales, public.sale_items,
  public.stock_movements, public.activity_logs
to authenticated;
grant all on
  public.settings, public.admins, public.categories, public.suppliers, public.products,
  public.purchases, public.purchase_items, public.sales, public.sale_items,
  public.stock_movements, public.activity_logs
to service_role;
grant usage on sequence public.supplier_code_seq to authenticated, service_role;

-- ---------- Row level security: only signed-in administrators ----------
do $$
declare t text;
begin
  foreach t in array array['settings','admins','categories','suppliers','products','purchases',
    'purchase_items','sales','sale_items','stock_movements','activity_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "admins full access" on public.%I', t);
    execute format('create policy "admins full access" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- ---------- Admin profile on sign-up ----------
create or replace function public.handle_new_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.admins (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created_admin on auth.users;
create trigger on_auth_user_created_admin after insert on auth.users
  for each row execute function public.handle_new_admin();

-- ---------- Product triggers: initial stock movement + activity ----------
create or replace function public.product_after_insert()
returns trigger language plpgsql as $$
begin
  if new.quantity > 0 then
    insert into public.stock_movements(product_id, product_name, sku, type, quantity_change, quantity_after, reference)
    values (new.id, new.name, new.sku, 'initial', new.quantity, new.quantity, 'Opening stock');
  end if;
  insert into public.activity_logs(action, entity, details) values ('created','product', new.name || ' (' || new.sku || ')');
  return new;
end $$;
drop trigger if exists product_after_insert on public.products;
create trigger product_after_insert after insert on public.products
  for each row execute function public.product_after_insert();

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- ============================================================
-- Transaction functions. Each call runs inside ONE Postgres
-- transaction: product rows are locked (FOR UPDATE), so stock
-- changes, the transaction record and movement history either
-- all succeed or all roll back. Stock can never go negative.
-- p_items: [{"product_id": "...", "quantity": 5, "unit_price": 40}]
-- ============================================================
create or replace function public.record_purchase(
  p_reference text, p_supplier_id uuid, p_date date, p_notes text, p_items jsonb)
returns uuid language plpgsql as $$
declare
  v_id uuid; v_item jsonb; v_prod public.products%rowtype;
  v_qty int; v_cost numeric; v_total numeric := 0; v_supplier text;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the purchase';
  end if;
  select name into v_supplier from public.suppliers where id = p_supplier_id;
  if v_supplier is null then raise exception 'Supplier not found'; end if;

  insert into public.purchases(reference, supplier_id, supplier_name, purchase_date, notes)
  values (p_reference, p_supplier_id, v_supplier, coalesce(p_date, current_date), p_notes)
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::int;
    v_cost := (v_item->>'unit_price')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be greater than zero'; end if;
    if v_cost is null or v_cost < 0 then raise exception 'Unit cost cannot be negative'; end if;

    update public.products set quantity = quantity + v_qty, purchase_price = v_cost, last_movement_at = now()
      where id = (v_item->>'product_id')::uuid returning * into v_prod;
    if not found then raise exception 'Product not found'; end if;

    insert into public.purchase_items(purchase_id, product_id, product_name, sku, quantity, unit_cost, line_total)
    values (v_id, v_prod.id, v_prod.name, v_prod.sku, v_qty, v_cost, v_qty * v_cost);
    insert into public.stock_movements(product_id, product_name, sku, type, quantity_change, quantity_after, reference)
    values (v_prod.id, v_prod.name, v_prod.sku, 'purchase', v_qty, v_prod.quantity, p_reference);
    v_total := v_total + v_qty * v_cost;
  end loop;

  update public.purchases set total = v_total where id = v_id;
  insert into public.activity_logs(action, entity, details)
  values ('recorded','purchase', p_reference || ' from ' || v_supplier || ' — ₹' || v_total);
  return v_id;
end $$;

create or replace function public.record_sale(
  p_reference text, p_date date, p_notes text, p_items jsonb)
returns uuid language plpgsql as $$
declare
  v_id uuid; v_item jsonb; v_prod public.products%rowtype;
  v_qty int; v_price numeric; v_total numeric := 0; v_cost numeric := 0;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the sale';
  end if;
  insert into public.sales(reference, sale_date, notes)
  values (p_reference, coalesce(p_date, current_date), p_notes) returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::int;
    v_price := (v_item->>'unit_price')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantity must be greater than zero'; end if;
    if v_price is null or v_price < 0 then raise exception 'Unit price cannot be negative'; end if;

    select * into v_prod from public.products where id = (v_item->>'product_id')::uuid for update;
    if not found then raise exception 'Product not found'; end if;
    if v_prod.quantity < v_qty then
      raise exception 'Insufficient stock for % (available %, requested %)', v_prod.name, v_prod.quantity, v_qty;
    end if;

    update public.products set quantity = quantity - v_qty, last_movement_at = now()
      where id = v_prod.id returning * into v_prod;
    insert into public.sale_items(sale_id, product_id, product_name, sku, quantity, unit_price, unit_cost, line_total)
    values (v_id, v_prod.id, v_prod.name, v_prod.sku, v_qty, v_price, v_prod.purchase_price, v_qty * v_price);
    insert into public.stock_movements(product_id, product_name, sku, type, quantity_change, quantity_after, reference)
    values (v_prod.id, v_prod.name, v_prod.sku, 'sale', -v_qty, v_prod.quantity, p_reference);
    v_total := v_total + v_qty * v_price;
    v_cost := v_cost + v_qty * v_prod.purchase_price;
  end loop;

  update public.sales set total = v_total, cost_total = v_cost where id = v_id;
  insert into public.activity_logs(action, entity, details)
  values ('recorded','sale', p_reference || ' — ₹' || v_total);
  return v_id;
end $$;

create or replace function public.adjust_stock(p_product_id uuid, p_new_quantity int, p_reason text)
returns void language plpgsql as $$
declare v_prod public.products%rowtype; v_old int;
begin
  if p_new_quantity < 0 then raise exception 'Stock cannot be negative'; end if;
  select * into v_prod from public.products where id = p_product_id for update;
  if not found then raise exception 'Product not found'; end if;
  v_old := v_prod.quantity;
  if v_old = p_new_quantity then return; end if;
  update public.products set quantity = p_new_quantity, last_movement_at = now() where id = p_product_id;
  insert into public.stock_movements(product_id, product_name, sku, type, quantity_change, quantity_after, reference)
  values (p_product_id, v_prod.name, v_prod.sku, 'adjustment', p_new_quantity - v_old, p_new_quantity, coalesce(nullif(p_reason,''),'Manual adjustment'));
  insert into public.activity_logs(action, entity, details)
  values ('adjusted','stock', v_prod.name || ': ' || v_old || ' → ' || p_new_quantity);
end $$;

grant execute on function public.record_purchase(text, uuid, date, text, jsonb) to authenticated;
grant execute on function public.record_sale(text, date, text, jsonb) to authenticated;
grant execute on function public.adjust_stock(uuid, int, text) to authenticated;
revoke execute on function public.record_purchase(text, uuid, date, text, jsonb) from anon, public;
revoke execute on function public.record_sale(text, date, text, jsonb) from anon, public;
revoke execute on function public.adjust_stock(uuid, int, text) from anon, public;

insert into public.settings(id) values (1) on conflict (id) do nothing;
