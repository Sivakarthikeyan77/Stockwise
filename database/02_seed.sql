-- ============================================================
-- STOCKWISE demo data — college stationery shop (INR prices)
-- Safe to re-run: ON CONFLICT DO NOTHING + guard on demo refs.
-- ============================================================

update public.settings set shop_name = 'Campus Stationery Store', contact_email = 'store@college.edu',
  contact_phone = '+91 98400 12345', address = 'Ground Floor, Main Block, College Campus'
where id = 1 and contact_email is null;

insert into public.categories(name, description) values
  ('Notebooks','Ruled, unruled and long-size notebooks'),
  ('Pens','Ball, gel and fountain pens'),
  ('Pencils','Graphite pencils, erasers and sharpeners'),
  ('Records','Lab record and observation notebooks'),
  ('Drawing Materials','Drafters, sheets, colours and instruments'),
  ('Office Supplies','Files, staplers, tapes and calculators')
on conflict (name) do nothing;

insert into public.suppliers(code, name, contact_person, phone, email, address) values
  ('SUP-001','Classmate (ITC) Distributors','Ravi Kumar','+91 94440 11223','orders@classmate-dist.in','Guindy, Chennai'),
  ('SUP-002','Cello Pens Wholesale','Priya Sharma','+91 98765 43210','sales@cellowholesale.in','Andheri East, Mumbai'),
  ('SUP-003','Camlin Kokuyo Agencies','Arun Prakash','+91 90030 55667','supply@camlinagency.in','T. Nagar, Chennai'),
  ('SUP-004','Sri Lakshmi Paper Mart','Lakshmi Narayanan','+91 99620 78901','lakshmipaper@gmail.com','Sowcarpet, Chennai')
on conflict (code) do nothing;
select setval('public.supplier_code_seq', greatest((select count(*) from public.suppliers), 4));

insert into public.products(name, sku, description, category_id, supplier_id, purchase_price, selling_price, quantity, min_stock)
select v.name, v.sku, v.description, c.id, s.id, v.pp, v.sp, v.qty, v.min
from (values
  ('Classmate Long Notebook 172 Pages','NB-CLM-172','Single line, long size','Notebooks','SUP-001',48,60,140,30),
  ('Classmate Notebook 240 Pages','NB-CLM-240','Unruled, soft cover','Notebooks','SUP-001',68,85,22,25),
  ('Spiral Notebook A4 200 Pages','NB-SPR-A4','Wiro-bound, ruled','Notebooks','SUP-004',75,95,48,15),
  ('Cello Gripper Ball Pen Blue','PN-CEL-GRB','0.7 mm, pack of 1','Pens','SUP-002',7,10,320,80),
  ('Reynolds Trimax Gel Pen Black','PN-REY-TRX','Smooth gel ink','Pens','SUP-002',32,45,18,30),
  ('Pilot V7 Hi-Tecpoint Blue','PN-PIL-V7','Liquid ink roller','Pens','SUP-002',52,70,0,15),
  ('Apsara Platinum Pencils (10)','PC-APS-PLT','Extra dark, box of 10','Pencils','SUP-003',45,60,75,20),
  ('Natraj Eraser & Sharpener Kit','PC-NAT-KIT','Combo pack','Pencils','SUP-003',18,25,9,20),
  ('Physics Lab Record','RC-PHY-LAB','Hard bound, 120 pages','Records','SUP-004',55,75,60,20),
  ('Chemistry Observation Book','RC-CHE-OBS','Graph + ruled','Records','SUP-004',40,55,12,15),
  ('Engineering Drafter (Mini)','DR-DRF-MIN','Precision mini drafter','Drawing Materials','SUP-003',380,450,14,5),
  ('A1 Drawing Sheets (Pack of 10)','DR-SHT-A1','Cartridge paper','Drawing Materials','SUP-004',85,110,0,10),
  ('Camlin Oil Pastels 25 Shades','DR-CAM-OP25','Assorted colours','Drawing Materials','SUP-003',70,90,26,10),
  ('Casio FX-991ES Plus Calculator','OS-CAS-991','Scientific, 417 functions','Office Supplies','SUP-002',980,1150,8,5),
  ('Kangaro Stapler No. 10','OS-KAN-ST10','With 1000 pins','Office Supplies','SUP-002',62,80,35,10),
  ('Transparent Document Folder','OS-DOC-FLD','A4 button file','Office Supplies','SUP-004',12,20,4,25),
  ('Fevistick Glue Stick 15g','OS-FEV-GLU','Non-toxic','Office Supplies','SUP-003',22,30,58,15),
  ('Geometry Box (Camlin Scholar)','DR-CAM-GEO','Complete set','Drawing Materials','SUP-003',95,125,31,10)
) as v(name, sku, description, cat, sup, pp, sp, qty, min)
join public.categories c on c.name = v.cat
join public.suppliers s on s.code = v.sup
on conflict (sku) do nothing;

-- Historical transactions over the last 14 days (records only; current stock above is final).
do $$
declare
  d int; v_sale uuid; v_pur uuid; p record; q int; ref text; n int;
begin
  if exists (select 1 from public.sales where reference like 'SAL-DEMO-%') then return; end if;
  for d in reverse 13..0 loop
    for n in 1..(2 + (d % 3)) loop
      ref := 'SAL-DEMO-' || lpad((13-d)::text,2,'0') || '-' || n;
      insert into public.sales(reference, sale_date, created_at) values (ref, current_date - d, now() - (d || ' days')::interval)
        returning id into v_sale;
      for p in select * from public.products where quantity > 0 order by md5(sku || ref) limit 2 loop
        q := 1 + (abs(hashtext(p.sku || ref)) % 6);
        insert into public.sale_items(sale_id, product_id, product_name, sku, quantity, unit_price, unit_cost, line_total)
        values (v_sale, p.id, p.name, p.sku, q, p.selling_price, p.purchase_price, q * p.selling_price);
      end loop;
      update public.sales s set total = x.t, cost_total = x.c
        from (select sum(line_total) t, sum(quantity*unit_cost) c from public.sale_items where sale_id = v_sale) x
        where s.id = v_sale;
    end loop;
    if d % 4 = 0 then
      ref := 'PUR-DEMO-' || lpad((13-d)::text,2,'0');
      insert into public.purchases(reference, supplier_id, supplier_name, purchase_date, notes, created_at)
      select ref, id, name, current_date - d, 'Demo restock', now() - (d || ' days')::interval
        from public.suppliers where code = 'SUP-00' || (1 + d % 4) returning id into v_pur;
      for p in select pr.* from public.products pr join public.suppliers s on s.id = pr.supplier_id
               where s.code = 'SUP-00' || (1 + d % 4) limit 3 loop
        q := 20 + (abs(hashtext(p.sku || ref)) % 40);
        insert into public.purchase_items(purchase_id, product_id, product_name, sku, quantity, unit_cost, line_total)
        values (v_pur, p.id, p.name, p.sku, q, p.purchase_price, q * p.purchase_price);
      end loop;
      update public.purchases set total = coalesce((select sum(line_total) from public.purchase_items where purchase_id = v_pur),0) where id = v_pur;
    end if;
  end loop;
  insert into public.activity_logs(action, entity, details) values ('seeded','system','Demo data loaded');
end $$;
