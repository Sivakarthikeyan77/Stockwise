-- StockWise role portals, barcode registry and role-checked transaction wrappers.
-- Apply only after 01_schema.sql and 05_safe_backup_reset_restore.sql.

alter table public.products add column if not exists barcode text;
create unique index if not exists products_barcode_unique
  on public.products (lower(trim(barcode))) where barcode is not null and trim(barcode) <> '';

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','manager','restocking_employee','billing_employee')),
  assigned_by uuid references auth.users(id),
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.current_stockwise_role()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.user_roles where user_id = auth.uid()), 'billing_employee');
$$;

-- Existing admin accounts are the existing owners; newly invited accounts default to least privilege.
insert into public.user_roles(user_id, role)
select id, case when row_number() over (order by created_at, id) = 1 then 'owner' else 'billing_employee' end
from public.admins
on conflict (user_id) do nothing;

create or replace function public.stockwise_assign_default_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_roles(user_id, role) values (new.id, 'billing_employee') on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists stockwise_default_role_after_signup on auth.users;
create trigger stockwise_default_role_after_signup after insert on auth.users
for each row execute function public.stockwise_assign_default_role();

create or replace function public.assign_stockwise_role(p_user_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_actor text;
begin
  v_actor := public.current_stockwise_role();
  if v_actor not in ('owner','manager') then raise exception 'Not authorized to manage portal roles'; end if;
  if p_role not in ('owner','manager','restocking_employee','billing_employee') then raise exception 'Invalid portal role'; end if;
  if v_actor = 'manager' and p_role in ('owner','manager') then raise exception 'Managers cannot assign owner or manager authority'; end if;
  if v_actor = 'manager' and p_user_id = auth.uid() then raise exception 'Managers cannot change their own portal role'; end if;
  if v_actor = 'manager' and exists (select 1 from public.user_roles where user_id = p_user_id and role in ('owner','manager')) then raise exception 'Managers cannot change owner or manager accounts'; end if;
  if v_actor <> 'owner' and p_role = 'owner' then raise exception 'Only the existing owner can assign owner authority'; end if;
  if v_actor = 'owner' and p_role = 'owner' and exists (select 1 from public.user_roles where role = 'owner' and user_id <> p_user_id) then raise exception 'StockWise supports one active owner account'; end if;
  if p_user_id = auth.uid() and p_role <> 'owner' and v_actor = 'owner' then raise exception 'Owner cannot remove their own owner authority'; end if;
  insert into public.user_roles(user_id, role, assigned_by, updated_at)
  values (p_user_id, p_role, auth.uid(), now())
  on conflict (user_id) do update set role = excluded.role, assigned_by = excluded.assigned_by, updated_at = now();
  insert into public.activity_logs(action, entity, details)
  values ('role_changed','employee', p_user_id::text || ' assigned ' || p_role);
end $$;

alter table public.user_roles enable row level security;
drop policy if exists user_roles_read on public.user_roles;
create policy user_roles_read on public.user_roles for select to authenticated
using (user_id = auth.uid() or public.current_stockwise_role() in ('owner','manager'));
drop policy if exists user_roles_owner_write on public.user_roles;
create policy user_roles_owner_write on public.user_roles for all to authenticated
using (public.current_stockwise_role() = 'owner') with check (public.current_stockwise_role() = 'owner');
grant select on public.user_roles to authenticated;
grant execute on function public.current_stockwise_role() to authenticated;
revoke execute on function public.assign_stockwise_role(uuid,text) from public, anon;
grant execute on function public.assign_stockwise_role(uuid,text) to authenticated;

-- Replace the original all-admins policies with role-specific access.
do $$ declare t text; begin
  foreach t in array array['settings','admins','categories','suppliers','products','purchases','purchase_items','sales','sale_items','stock_movements','activity_logs'] loop
    execute format('drop policy if exists "admins full access" on public.%I', t);
  end loop;
end $$;

create policy settings_read_roles on public.settings for select to authenticated using (public.current_stockwise_role() in ('owner','manager','restocking_employee','billing_employee'));
create policy settings_owner_only on public.settings for all to authenticated
using (public.current_stockwise_role() = 'owner') with check (public.current_stockwise_role() = 'owner');
create policy admins_read_scoped on public.admins for select to authenticated
using (id = auth.uid() or public.current_stockwise_role() in ('owner','manager'));
create policy admins_owner_update on public.admins for update to authenticated
using (public.current_stockwise_role() = 'owner') with check (public.current_stockwise_role() = 'owner');

create policy categories_read_roles on public.categories for select to authenticated using (public.current_stockwise_role() in ('owner','manager','restocking_employee','billing_employee'));
create policy categories_write_ops on public.categories for all to authenticated
using (public.current_stockwise_role() in ('owner','manager')) with check (public.current_stockwise_role() in ('owner','manager'));

create policy suppliers_read_ops on public.suppliers for select to authenticated using (public.current_stockwise_role() in ('owner','manager','restocking_employee'));
create policy suppliers_write_ops on public.suppliers for all to authenticated
using (public.current_stockwise_role() in ('owner','manager')) with check (public.current_stockwise_role() in ('owner','manager'));

create policy products_read_roles on public.products for select to authenticated using (public.current_stockwise_role() in ('owner','manager','restocking_employee','billing_employee'));
create policy products_insert_ops on public.products for insert to authenticated
with check (public.current_stockwise_role() in ('owner','manager'));
create policy products_update_ops on public.products for update to authenticated
using (public.current_stockwise_role() in ('owner','manager')) with check (public.current_stockwise_role() in ('owner','manager'));
create policy products_delete_ops on public.products for delete to authenticated
using (public.current_stockwise_role() in ('owner','manager'));

alter table public.purchases add column if not exists actor_id uuid references auth.users(id) default auth.uid();
create index if not exists purchases_actor_idx on public.purchases(actor_id, purchase_date desc);
create policy purchases_read_ops on public.purchases for select to authenticated using (public.current_stockwise_role() in ('owner','manager'));
create policy purchases_read_own on public.purchases for select to authenticated using (public.current_stockwise_role() = 'restocking_employee' and actor_id = auth.uid());
create policy purchase_items_read_ops on public.purchase_items for select to authenticated using (public.current_stockwise_role() in ('owner','manager'));
create policy purchase_items_read_own on public.purchase_items for select to authenticated using (public.current_stockwise_role() = 'restocking_employee' and exists (select 1 from public.purchases p where p.id = purchase_id and p.actor_id = auth.uid()));

alter table public.sales add column if not exists actor_id uuid references auth.users(id) default auth.uid();
create index if not exists sales_actor_idx on public.sales(actor_id, sale_date desc);

create policy sales_read_ops on public.sales for select to authenticated using (public.current_stockwise_role() in ('owner','manager'));
create policy sales_read_own on public.sales for select to authenticated using (public.current_stockwise_role() = 'billing_employee' and actor_id = auth.uid());
create policy sale_items_read_ops on public.sale_items for select to authenticated using (public.current_stockwise_role() in ('owner','manager'));
create policy sale_items_read_own on public.sale_items for select to authenticated using (public.current_stockwise_role() = 'billing_employee' and exists (select 1 from public.sales s where s.id = sale_id and s.actor_id = auth.uid()));

alter table public.stock_movements add column if not exists actor_id uuid references auth.users(id) default auth.uid();
create index if not exists stock_movements_actor_idx on public.stock_movements(actor_id, created_at desc);
create policy movements_read_ops on public.stock_movements for select to authenticated using (public.current_stockwise_role() in ('owner','manager'));
create policy movements_read_own on public.stock_movements for select to authenticated using (actor_id = auth.uid());
create policy movements_insert_ops on public.stock_movements for insert to authenticated with check (public.current_stockwise_role() in ('owner','manager'));
alter table public.activity_logs add column if not exists actor_id uuid references auth.users(id) default auth.uid();
create index if not exists activity_logs_actor_idx on public.activity_logs(actor_id, created_at desc);
create policy activity_read_ops on public.activity_logs for select to authenticated using (public.current_stockwise_role() in ('owner','manager'));
create policy activity_read_own on public.activity_logs for select to authenticated using (actor_id = auth.uid());
create policy activity_insert_roles on public.activity_logs for insert to authenticated with check (public.current_stockwise_role() in ('owner','manager','restocking_employee','billing_employee'));

-- SECURITY DEFINER wrappers enforce role checks while reusing the existing atomic transaction functions.
create or replace function public.stockwise_record_purchase(p_reference text, p_supplier_id uuid, p_date date, p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if public.current_stockwise_role() not in ('owner','manager','restocking_employee') then raise exception 'Your portal cannot post purchases'; end if;
  return public.record_purchase(p_reference,p_supplier_id,p_date,p_notes,p_items);
end $$;
create or replace function public.stockwise_record_sale(p_reference text, p_date date, p_notes text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if public.current_stockwise_role() not in ('owner','manager','billing_employee') then raise exception 'Your portal cannot post sales'; end if;
  return public.record_sale(p_reference,p_date,p_notes,p_items);
end $$;
revoke execute on function public.stockwise_record_purchase(text,uuid,date,text,jsonb) from public, anon;
revoke execute on function public.stockwise_record_sale(text,date,text,jsonb) from public, anon;
grant execute on function public.stockwise_record_purchase(text,uuid,date,text,jsonb) to authenticated;
grant execute on function public.stockwise_record_sale(text,date,text,jsonb) to authenticated;

-- Protect destructive recovery and currency conversion RPCs: the old implementations
-- are renamed as private internals, then exposed only through Owner-checked wrappers.
alter function public.export_stockwise_operational_backup() rename to export_stockwise_operational_backup_internal;
alter function public.reset_stockwise_operational_data() rename to reset_stockwise_operational_data_internal;
alter function public.restore_stockwise_operational_backup(jsonb) rename to restore_stockwise_operational_backup_internal;
alter function public.change_base_currency(text,numeric) rename to change_base_currency_internal;
revoke execute on function public.export_stockwise_operational_backup_internal() from public, anon, authenticated;
revoke execute on function public.reset_stockwise_operational_data_internal() from public, anon, authenticated;
revoke execute on function public.restore_stockwise_operational_backup_internal(jsonb) from public, anon, authenticated;
revoke execute on function public.change_base_currency_internal(text,numeric) from public, anon, authenticated;

create or replace function public.export_stockwise_operational_backup()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if public.current_stockwise_role() <> 'owner' then raise exception 'Only the owner can create a full business backup'; end if;
  return public.export_stockwise_operational_backup_internal();
end $$;
create or replace function public.reset_stockwise_operational_data()
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_stockwise_role() <> 'owner' then raise exception 'Only the owner can reset business data'; end if;
  perform public.reset_stockwise_operational_data_internal();
end $$;
create or replace function public.restore_stockwise_operational_backup(p_backup jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_stockwise_role() <> 'owner' then raise exception 'Only the owner can restore a business backup'; end if;
  perform public.restore_stockwise_operational_backup_internal(p_backup);
end $$;
create or replace function public.change_base_currency(p_new_currency text, p_rate numeric)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_stockwise_role() <> 'owner' then raise exception 'Only the owner can change the shop base currency'; end if;
  perform public.change_base_currency_internal(p_new_currency,p_rate);
end $$;

grant execute on function public.export_stockwise_operational_backup() to authenticated;
grant execute on function public.reset_stockwise_operational_data() to authenticated;
grant execute on function public.restore_stockwise_operational_backup(jsonb) to authenticated;
grant execute on function public.change_base_currency(text,numeric) to authenticated;
