-- Synthetic fixtures for local development only. Never run against the live demo.
insert into pharmacy.categories (id,name_en,name_ar) values
  ('analgesic','Pain relief','مسكنات'), ('baby','Baby care','الأم والطفل'), ('skin','Skin care','العناية بالبشرة');
insert into pharmacy.medicines (id,name,cat,buy,sell,qty,min) values
  ('m01','Demo pain relief','analgesic',45,78,120,8), ('m02','Demo baby cream','baby',80,175,30,5),
  ('m03','Demo moisturizer','skin',50,90,20,5);
insert into pharmacy.store_products (id,medicine_id,name_ar,brand,size,cat,price) values
  ('local-1','m01','مسكن تجريبي','ماركة تجريبية','٢٤ قرص','analgesic',78),
  ('local-2','m02','كريم أطفال تجريبي','ماركة تجريبية','١٢٥ جم','baby',175),
  ('local-3','m03','كريم ترطيب تجريبي','ماركة تجريبية','٥٠ جم','skin',90);
insert into pharmacy.settings (key,value) values ('pharmacy','{"name":"Local Demo","currency":"EGP","taxRate":14}'::jsonb);
insert into pharmacy.suppliers (id,name,terms) values ('s01','Demo supplier','Cash');
-- One opening batch per seeded medicine, so batch quantities and the medicine
-- quantity agree from the first row.
insert into pharmacy.medicine_batches (id,medicine_id,batch_number,expiry_date,initial_quantity,available_quantity,unit_cost,selling_price,status)
select 'ob'||md5(m.id), m.id, 'OPENING', m.expiry, m.qty, m.qty, m.buy, m.sell,
       case when m.qty > 0 then 'Active' else 'Depleted' end
  from pharmacy.medicines m;
-- Opening balances for the seeded stock, so the movement ledger starts from a known
-- baseline instead of claiming history that never happened.
insert into pharmacy.stock_movements (medicine_id,movement_type,qty_change,qty_before,qty_after,reference_type,reference_id,reason)
select m.id,'OPENING_BALANCE',m.qty,0,m.qty,'migration','seed','Synthetic opening balance for local development'
  from pharmacy.medicines m where m.qty > 0;
