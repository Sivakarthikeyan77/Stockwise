-- StockWise advanced operations: batches/expiry, customers, returns, stock counts,
-- product units and discount-aware sales. Apply after migrations 01, 07 and 08.

alter table public.products add column if not exists expiry_required boolean not null default false;
alter table public.products add column if not exists base_unit text not null default 'piece';
alter table public.products add column if not exists gst_rate numeric(5,2) not null default 0 check (gst_rate between 0 and 100);
alter table public.sales add column if not exists discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0);
alter table public.sales add column if not exists customer_name text;
alter table public.sales add column if not exists customer_phone text;

create table if not exists public.customers (
 id uuid primary key default gen_random_uuid(), name text not null, phone text not null,
 email text, address text, created_at timestamptz not null default now(),
 constraint customers_phone_nonempty check (length(trim(phone)) >= 7)
);
create unique index if not exists customers_phone_normalized_unique on public.customers(regexp_replace(phone,'[^0-9]','','g'));

create table if not exists public.product_batches (
 id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products(id) on delete cascade,
 batch_code text not null, quantity integer not null default 0 check(quantity >= 0),
 expiry_date date, received_at date not null default current_date, supplier_id uuid references public.suppliers(id),
 notes text, created_at timestamptz not null default now(),
 unique(product_id,batch_code)
);
create index if not exists product_batches_expiry_idx on public.product_batches(expiry_date) where expiry_date is not null;

create table if not exists public.stock_returns (
 id uuid primary key default gen_random_uuid(), reference text not null unique,
 return_type text not null check(return_type in ('customer','supplier')),
 counterparty text, reason text not null, total numeric(12,2) not null default 0,
 created_by uuid references auth.users(id) default auth.uid(), created_at timestamptz not null default now()
);
create table if not exists public.stock_return_items (
 id uuid primary key default gen_random_uuid(), return_id uuid not null references public.stock_returns(id) on delete cascade,
 product_id uuid references public.products(id), product_name text not null, sku text not null,
 quantity integer not null check(quantity > 0), unit_price numeric(12,2) not null check(unit_price >= 0)
);

create table if not exists public.stock_counts (
 id uuid primary key default gen_random_uuid(), reference text not null unique,
 status text not null default 'draft' check(status in ('draft','applied','cancelled')),
 notes text, created_by uuid references auth.users(id) default auth.uid(), created_at timestamptz not null default now(), applied_at timestamptz
);
create table if not exists public.stock_count_items (
 id uuid primary key default gen_random_uuid(), count_id uuid not null references public.stock_counts(id) on delete cascade,
 product_id uuid not null references public.products(id), system_quantity integer not null,
 counted_quantity integer not null check(counted_quantity >= 0), variance integer generated always as (counted_quantity-system_quantity) stored,
 unique(count_id,product_id)
);

create table if not exists public.product_units (
 id uuid primary key default gen_random_uuid(), product_id uuid not null references public.products(id) on delete cascade,
 unit_name text not null, base_units numeric(12,3) not null check(base_units > 0 and base_units = trunc(base_units)), barcode text,
 unique(product_id,unit_name)
);

alter table public.customers enable row level security;
alter table public.product_batches enable row level security;
alter table public.stock_returns enable row level security;
alter table public.stock_return_items enable row level security;
alter table public.stock_counts enable row level security;
alter table public.stock_count_items enable row level security;
alter table public.product_units enable row level security;

-- All operational screens are restricted to authenticated staff. Owner/manager
-- can review business-wide records; employees can create records within their role.
create policy customers_staff_access on public.customers for all to authenticated
 using (public.current_stockwise_role() in ('owner','manager','billing_employee'))
 with check (public.current_stockwise_role() in ('owner','manager','billing_employee'));
create policy batches_ops_read on public.product_batches for select to authenticated
 using (public.current_stockwise_role() in ('owner','manager','restocking_employee'));
create policy batches_ops_write on public.product_batches for all to authenticated
 using (public.current_stockwise_role() in ('owner','manager','restocking_employee'))
 with check (public.current_stockwise_role() in ('owner','manager','restocking_employee'));
create policy returns_read_ops on public.stock_returns for select to authenticated
 using (public.current_stockwise_role() in ('owner','manager'));
create policy returns_items_read_ops on public.stock_return_items for select to authenticated
 using (public.current_stockwise_role() in ('owner','manager'));
create policy counts_read_ops on public.stock_counts for select to authenticated
 using (public.current_stockwise_role() in ('owner','manager','restocking_employee'));
create policy counts_items_read_ops on public.stock_count_items for select to authenticated
 using (public.current_stockwise_role() in ('owner','manager','restocking_employee'));
create policy units_read_staff on public.product_units for select to authenticated using (true);
create policy units_write_ops on public.product_units for all to authenticated
 using (public.current_stockwise_role() in ('owner','manager','restocking_employee'))
 with check (public.current_stockwise_role() in ('owner','manager','restocking_employee'));

grant select,insert,update,delete on public.customers,public.product_batches,public.stock_returns,public.stock_return_items,public.stock_counts,public.stock_count_items,public.product_units to authenticated;

create or replace function public.stockwise_record_return(
 p_reference text,p_type text,p_counterparty text,p_reason text,p_items jsonb
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_role text; v_id uuid; v_item jsonb; v_product public.products%rowtype; v_qty integer; v_price numeric; v_total numeric:=0; v_remaining integer; v_batch record; v_take integer;
begin
 v_role:=public.current_stockwise_role();
 if v_role not in ('owner','manager','billing_employee','restocking_employee') then raise exception 'Not authorized'; end if;
 if p_type not in ('customer','supplier') then raise exception 'Invalid return type'; end if;
 if p_type='customer' and v_role not in ('owner','manager','billing_employee') then raise exception 'Only billing staff can record customer returns'; end if;
 if p_type='supplier' and v_role not in ('owner','manager','restocking_employee') then raise exception 'Only restocking staff can record supplier returns'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Add at least one return item'; end if;
 insert into public.stock_returns(reference,return_type,counterparty,reason) values(p_reference,p_type,p_counterparty,p_reason) returning id into v_id;
 for v_item in select * from jsonb_array_elements(p_items) loop
  select * into v_product from public.products where id=(v_item->>'product_id')::uuid for update;
  if not found then raise exception 'Product not found'; end if;
  v_qty:=(v_item->>'quantity')::integer; v_price:=coalesce((v_item->>'unit_price')::numeric,0);
  if v_qty<=0 or v_price<0 then raise exception 'Invalid return quantity or price'; end if;
  if p_type='supplier' and v_product.quantity<v_qty then raise exception 'Insufficient stock to return %',v_product.name; end if;
  if p_type='supplier' and v_product.expiry_required then
   v_remaining:=v_qty;
   for v_batch in select id,quantity from public.product_batches where product_id=v_product.id and quantity>0 order by expiry_date nulls first,received_at for update loop
    exit when v_remaining=0; v_take:=least(v_remaining,v_batch.quantity); update public.product_batches set quantity=quantity-v_take where id=v_batch.id; v_remaining:=v_remaining-v_take;
   end loop;
   if v_remaining>0 then raise exception 'Insufficient batch-tracked stock to return % to supplier',v_product.name; end if;
  end if;
  if p_type='customer' then update public.products set quantity=quantity+v_qty,last_movement_at=now() where id=v_product.id;
  else update public.products set quantity=quantity-v_qty,last_movement_at=now() where id=v_product.id; end if;
  insert into public.stock_return_items(return_id,product_id,product_name,sku,quantity,unit_price)
   values(v_id,v_product.id,v_product.name,v_product.sku,v_qty,v_price);
  insert into public.stock_movements(product_id,product_name,sku,type,quantity_change,quantity_after,reference)
   values(v_product.id,v_product.name,v_product.sku,'adjustment',case when p_type='customer' then v_qty else -v_qty end,
    (select quantity from public.products where id=v_product.id),p_reference);
  v_total:=v_total+v_qty*v_price;
 end loop;
 update public.stock_returns set total=v_total where id=v_id;
 insert into public.activity_logs(action,entity,details) values('recorded',p_type||'_return',p_reference||' · '||p_reason);
 return v_id;
end $$;

create or replace function public.stockwise_apply_stock_count(p_count_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_role text; r record;
begin
 v_role:=public.current_stockwise_role();
 if v_role not in ('owner','manager','restocking_employee') then raise exception 'Not authorized to apply stock counts'; end if;
 perform 1 from public.stock_counts where id=p_count_id and status='draft' for update;
 if not found then raise exception 'Stock count not found or already applied'; end if;
 for r in select i.*,p.name,p.sku,p.quantity as current_qty from public.stock_count_items i join public.products p on p.id=i.product_id where i.count_id=p_count_id for update of p loop
  if r.counted_quantity<>r.current_qty then
   update public.products set quantity=r.counted_quantity,last_movement_at=now() where id=r.product_id;
   insert into public.stock_movements(product_id,product_name,sku,type,quantity_change,quantity_after,reference)
    values(r.product_id,r.name,r.sku,'adjustment',r.counted_quantity-r.current_qty,r.counted_quantity,'Stock count');
  end if;
 end loop;
 update public.stock_counts set status='applied',applied_at=now() where id=p_count_id;
 insert into public.activity_logs(action,entity,details) values('applied','stock_count',p_count_id::text);
end $$;

revoke execute on function public.stockwise_record_return(text,text,text,text,jsonb) from public,anon;
revoke execute on function public.stockwise_apply_stock_count(uuid) from public,anon;
grant execute on function public.stockwise_record_return(text,text,text,text,jsonb) to authenticated;
grant execute on function public.stockwise_apply_stock_count(uuid) to authenticated;

create or replace function public.stockwise_record_sale_discount(
 p_reference text,p_date date,p_notes text,p_items jsonb,p_discount_amount numeric,p_customer_name text,p_customer_phone text
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_role text; v_id uuid; v_gross numeric;
begin
 v_role:=public.current_stockwise_role();
 if v_role not in ('owner','manager','billing_employee') then raise exception 'Your portal cannot post sales'; end if;
 if p_discount_amount<0 then raise exception 'Discount cannot be negative'; end if;
 if v_role='billing_employee' and p_discount_amount > coalesce((select sum((x->>'quantity')::numeric*(x->>'unit_price')::numeric) from jsonb_array_elements(p_items) x),0)*0.05 then
  raise exception 'Billing employee discount limit is 5 percent';
 end if;
 v_id:=public.stockwise_record_sale(p_reference,p_date,p_notes,p_items);
 select coalesce(sum((x->>'quantity')::numeric*(x->>'unit_price')::numeric),0) into v_gross from jsonb_array_elements(p_items) x;
 if p_discount_amount>v_gross then raise exception 'Discount cannot exceed bill subtotal'; end if;
 update public.sale_items set line_total=case when v_gross>0 then line_total*(1-p_discount_amount/v_gross) else line_total end where sale_id=v_id;
 update public.sales set total=v_gross-p_discount_amount,discount_amount=p_discount_amount,
  customer_name=nullif(trim(p_customer_name),''),customer_phone=nullif(trim(p_customer_phone),'') where id=v_id;
 insert into public.activity_logs(action,entity,details) values('discounted','sale',p_reference||' · discount '||p_discount_amount::text);
 return v_id;
end $$;
revoke execute on function public.stockwise_record_sale_discount(text,date,text,jsonb,numeric,text,text) from public,anon;
grant execute on function public.stockwise_record_sale_discount(text,date,text,jsonb,numeric,text,text) to authenticated;

-- Deterministic category/name classifier. It errs on the side of requiring expiry
-- tracking for food, medicines and personal-care consumables; it never labels stationery.
create or replace function public.stockwise_classify_expiry_requirement()
returns trigger language plpgsql as $$
declare v_category text;
begin
 select lower(coalesce(name,'')) into v_category from public.categories where id=new.category_id;
 if tg_op='UPDATE' then
  new.expiry_required := coalesce(old.expiry_required,false) or (
   lower(coalesce(new.name,'')) ~ '(milk|dairy|cheese|yogurt|curd|butter|paneer|food|beverage|drink|juice|snack|bakery|meat|egg|fruit|vegetable|frozen|ready.to.eat|medicine|medicin|pharma|pharmacy|paracetamol|ibuprofen|antibiotic|ointment|injection|tablet|capsule|syrup|drug|cosmetic|personal care|consumable|perishable|supplement|medical|healthcare|shampoo|toothpaste|soap|cream|lotion|sanitizer|vitamin|daily needs)'
   or coalesce(v_category,'') ~ '(food|dairy|beverage|medicine|medical|pharma|cosmetic|consumable|perishable|pharmacy|healthcare|daily needs)'
  );
 else
  new.expiry_required := (
   lower(coalesce(new.name,'')) ~ '(milk|dairy|cheese|yogurt|curd|butter|paneer|food|beverage|drink|juice|snack|bakery|meat|egg|fruit|vegetable|frozen|ready.to.eat|medicine|medicin|pharma|pharmacy|paracetamol|ibuprofen|antibiotic|ointment|injection|tablet|capsule|syrup|drug|cosmetic|personal care|consumable|perishable|supplement|medical|healthcare|shampoo|toothpaste|soap|cream|lotion|sanitizer|vitamin|daily needs)'
   or coalesce(v_category,'') ~ '(food|dairy|beverage|medicine|medical|pharma|cosmetic|consumable|perishable|pharmacy|healthcare|daily needs)'
  );
 end if;
 return new;
end $$;
drop trigger if exists products_expiry_classifier on public.products;
create trigger products_expiry_classifier before insert or update of name,category_id on public.products
for each row execute function public.stockwise_classify_expiry_requirement();

-- Allocate sales from the earliest unexpired batch first. An expiry-sensitive
-- product cannot be sold unless valid, dated batches cover the requested quantity.
create or replace function public.stockwise_allocate_sale_batch()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_required boolean; v_remaining integer:=new.quantity; r record; v_take integer;
begin
 select expiry_required into v_required from public.products where id=new.product_id;
 if not coalesce(v_required,false) then return new; end if;
 for r in select id,quantity from public.product_batches
   where product_id=new.product_id and expiry_date is not null and expiry_date>=current_date and quantity>0
   order by expiry_date,received_at,id for update
 loop
  exit when v_remaining=0;
  v_take:=least(v_remaining,r.quantity);
  update public.product_batches set quantity=quantity-v_take where id=r.id;
  v_remaining:=v_remaining-v_take;
 end loop;
 if v_remaining>0 then raise exception 'Insufficient unexpired batch stock for this product. Review expiry batches before billing.'; end if;
 return new;
end $$;
drop trigger if exists sale_items_expiry_allocation on public.sale_items;
create trigger sale_items_expiry_allocation before insert on public.sale_items
for each row execute function public.stockwise_allocate_sale_batch();
create policy counts_insert_ops on public.stock_counts for insert to authenticated
 with check (public.current_stockwise_role() in ('owner','manager','restocking_employee'));
create policy counts_items_insert_ops on public.stock_count_items for insert to authenticated
 with check (public.current_stockwise_role() in ('owner','manager','restocking_employee'));

create or replace function public.stockwise_record_purchase_batches(
 p_reference text,p_supplier_id uuid,p_date date,p_notes text,p_items jsonb
) returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_item jsonb; v_product public.products%rowtype; v_batch text; v_expiry date; v_items jsonb:='[]'::jsonb;
begin
 if public.current_stockwise_role() not in ('owner','manager','restocking_employee') then raise exception 'Your portal cannot post purchases'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Add at least one purchase item'; end if;
 for v_item in select * from jsonb_array_elements(p_items) loop
  select * into v_product from public.products where id=(v_item->>'product_id')::uuid;
  if not found then raise exception 'Product not found'; end if;
  v_batch:=nullif(trim(v_item->>'batch_code'),''); v_expiry:=nullif(v_item->>'expiry_date','')::date;
  if v_product.expiry_required and v_expiry is null then raise exception 'Expiry date is mandatory for %',v_product.name; end if;
  if v_expiry is not null and v_expiry<current_date then raise exception 'A purchase batch cannot already be expired'; end if;
  if v_batch is null and (v_product.expiry_required or v_expiry is not null) then v_batch:='AUTO-'||substr(gen_random_uuid()::text,1,8); end if;
  if v_batch is not null then v_item:=jsonb_set(v_item,'{batch_code}',to_jsonb(v_batch),true); end if;
  v_items:=v_items||jsonb_build_array(v_item);
 end loop;
 v_id:=public.stockwise_record_purchase(p_reference,p_supplier_id,p_date,p_notes,v_items);
 for v_item in select * from jsonb_array_elements(v_items) loop
  v_batch:=nullif(trim(v_item->>'batch_code'),''); v_expiry:=nullif(v_item->>'expiry_date','')::date;
  if v_batch is not null then
   insert into public.product_batches(product_id,batch_code,quantity,expiry_date,received_at,supplier_id)
   values((v_item->>'product_id')::uuid,v_batch,(v_item->>'quantity')::integer,v_expiry,coalesce(p_date,current_date),p_supplier_id);
  end if;
 end loop;
 return v_id;
end $$;
revoke execute on function public.stockwise_record_purchase_batches(text,uuid,date,text,jsonb) from public,anon;
grant execute on function public.stockwise_record_purchase_batches(text,uuid,date,text,jsonb) to authenticated;

create or replace function public.stockwise_audit_advanced_row()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_table_name='product_batches' then
  if new.expiry_date is not null then update public.products set expiry_required=true where id=new.product_id; end if;
  insert into public.activity_logs(action,entity,details) values(case when tg_op='INSERT' then 'batch_registered' else 'batch_quantity_updated' end,'expiry_batch',new.batch_code||' · product '||new.product_id::text||' · qty '||new.quantity::text);
 elsif tg_table_name='product_units' then
  insert into public.activity_logs(action,entity,details) values('unit_conversion_saved','product_unit',new.unit_name||' = '||new.base_units::text||' base units · product '||new.product_id::text);
 elsif tg_table_name='customers' then
  insert into public.activity_logs(action,entity,details) values('customer_saved','customer',new.name||' · '||new.phone);
 end if;
 return new;
end $$;
drop trigger if exists product_batches_audit on public.product_batches;
create trigger product_batches_audit after insert or update on public.product_batches for each row execute function public.stockwise_audit_advanced_row();
drop trigger if exists product_units_audit on public.product_units;
create trigger product_units_audit after insert or update on public.product_units for each row execute function public.stockwise_audit_advanced_row();
drop trigger if exists customers_audit on public.customers;
create trigger customers_audit after insert or update on public.customers for each row execute function public.stockwise_audit_advanced_row();
create policy returns_read_own on public.stock_returns for select to authenticated
 using (created_by=auth.uid());
create policy returns_items_read_own on public.stock_return_items for select to authenticated
 using (exists(select 1 from public.stock_returns r where r.id=return_id and r.created_by=auth.uid()));

create table if not exists public.business_expenses (
 id uuid primary key default gen_random_uuid(), expense_date date not null default current_date,
 category text not null, description text not null, amount numeric(12,2) not null check(amount>0),
 created_by uuid references auth.users(id) default auth.uid(), created_at timestamptz not null default now()
);
alter table public.business_expenses enable row level security;
create policy expenses_read_ops on public.business_expenses for select to authenticated
 using (public.current_stockwise_role() in ('owner','manager'));
create policy expenses_insert_ops on public.business_expenses for insert to authenticated
 with check (public.current_stockwise_role() in ('owner','manager'));
grant select,insert on public.business_expenses to authenticated;
create or replace function public.stockwise_audit_expense()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into public.activity_logs(action,entity,details) values('expense_recorded','business_expense',new.category||' · '||new.description||' · '||new.amount::text);
 return new;
end $$;
drop trigger if exists business_expenses_audit on public.business_expenses;
create trigger business_expenses_audit after insert on public.business_expenses for each row execute function public.stockwise_audit_expense();
