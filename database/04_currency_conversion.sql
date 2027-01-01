-- STOCKWISE 2.0 — safe base-currency conversion migration
-- Run once in Supabase SQL Editor after database/01_schema.sql.
-- The UI fetches the current market rate and calls change_base_currency.

alter table public.sales
  add column if not exists original_currency text,
  add column if not exists original_total numeric(14,4),
  add column if not exists fx_rate_to_base numeric(18,8) not null default 1,
  add column if not exists fx_updated_at timestamptz;
alter table public.purchases
  add column if not exists original_currency text,
  add column if not exists original_total numeric(14,4),
  add column if not exists fx_rate_to_base numeric(18,8) not null default 1,
  add column if not exists fx_updated_at timestamptz;

create table if not exists public.currency_conversion_logs (
  id uuid primary key default gen_random_uuid(),
  from_currency text not null,
  to_currency text not null,
  rate numeric(18,8) not null check (rate > 0),
  source text not null default 'open.er-api.com',
  changed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.currency_conversion_logs enable row level security;
drop policy if exists "authenticated can read currency conversion logs" on public.currency_conversion_logs;
create policy "authenticated can read currency conversion logs" on public.currency_conversion_logs
  for select to authenticated using (true);
grant select on public.currency_conversion_logs to authenticated;
grant all on public.currency_conversion_logs to service_role;

create or replace function public.change_base_currency(p_new_currency text, p_rate numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_currency text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from public.admins where id = auth.uid()) then raise exception 'Administrator access required'; end if;
  if p_new_currency !~ '^[A-Z]{3}$' then raise exception 'Currency must be a three-letter ISO code'; end if;
  if p_rate is null or p_rate <= 0 then raise exception 'A positive exchange rate is required'; end if;

  select currency into v_old_currency from public.settings where id = 1 for update;
  if v_old_currency is null then raise exception 'Shop settings not found'; end if;
  if v_old_currency = p_new_currency then return; end if;

  -- Preserve the first recorded transaction currency/amount while converting
  -- the operational ledger into the new shop base currency atomically.
  update public.sales
    set original_currency = coalesce(original_currency, v_old_currency),
        original_total = coalesce(original_total, total),
        fx_rate_to_base = fx_rate_to_base * p_rate,
        fx_updated_at = now(),
        total = round(total * p_rate, 2),
        cost_total = round(cost_total * p_rate, 2);
  update public.sale_items
    set unit_price = round(unit_price * p_rate, 2),
        unit_cost = round(unit_cost * p_rate, 2),
        line_total = round(line_total * p_rate, 2);

  update public.purchases
    set original_currency = coalesce(original_currency, v_old_currency),
        original_total = coalesce(original_total, total),
        fx_rate_to_base = fx_rate_to_base * p_rate,
        fx_updated_at = now(),
        total = round(total * p_rate, 2);
  update public.purchase_items
    set unit_cost = round(unit_cost * p_rate, 2),
        line_total = round(line_total * p_rate, 2);

  update public.products
    set purchase_price = round(purchase_price * p_rate, 2),
        selling_price = round(selling_price * p_rate, 2);

  update public.settings set currency = p_new_currency, updated_at = now() where id = 1;
  insert into public.currency_conversion_logs(from_currency, to_currency, rate, changed_by)
    values (v_old_currency, p_new_currency, p_rate, auth.uid());
  insert into public.activity_logs(action, entity, details)
    values ('converted', 'currency', v_old_currency || ' → ' || p_new_currency || ' at ' || p_rate::text);
end;
$$;

grant execute on function public.change_base_currency(text, numeric) to authenticated;
revoke execute on function public.change_base_currency(text, numeric) from anon, public;
