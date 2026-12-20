-- Demo storefront catalogue fixture
--
-- Restores the shop exactly as it is on the live demo: 25 storefront products, the 18
-- medicines they link to, one opening batch and one opening stock movement per medicine.
-- Product photos live in the repo at public/photos/p1.jpg ... p25.jpg and are referenced
-- by the product id, so no image is fetched at seed time.
--
-- Run once after the schema, the base seed and the numbered migrations, against a
-- database you are rebuilding from scratch:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/seed.sql
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0006_storefront_brands.sql
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/storefront_catalog.sql
--
-- Safe to re-run. On a database that already holds the catalogue, re-running resets the
-- catalogue's presentation fields (name, brand, size, form, category, price, tags, rating,
-- compare-at price, created_at) to the values below. It never touches stock: medicine
-- quantities, batches and movements that already exist are left exactly as they are, so
-- orders, invoices and the stock ledger are not affected.

begin;

-- 0. The medicine categories the catalogue's medicines belong to. The base seed only
--    creates three of them; the shop needs the full set. Existing rows are left alone.
insert into pharmacy.categories (id,name_en,name_ar) values
  ('analgesic','Analgesics','مسكنات'),
  ('antibiotic','Antibiotics','مضادات حيوية'),
  ('baby','Baby Care','الأم والطفل'),
  ('cardio','Cardiovascular','أدوية القلب والضغط'),
  ('diabetes','Diabetes Care','أدوية السكر'),
  ('firstaid','First Aid','إسعافات أولية'),
  ('gastro','Gastro','أدوية المعدة'),
  ('resp','Respiratory','أدوية الجهاز التنفسي'),
  ('skin','Skin Care','العناية بالبشرة'),
  ('vitamin','Vitamins','فيتامينات ومكملات')
on conflict (id) do nothing;

-- 1. The medicines the catalogue links to. Only the descriptive columns are written on
--    conflict, so an existing row keeps its quantity, reorder point and expiry date.
insert into pharmacy.medicines (id,name,generic,cat,barcode,sku,buy,sell,qty,min,expiry,mfr,form,active) values
  ('m01','Panadol Extra','Paracetamol + Caffeine','analgesic',6221001100014,'PAN-EXT-24',62.00,78.00,131,40,'2028-04-30','GSK','24 tablets',true),
  ('m05','Augmentin 1 g','Amoxicillin + Clavulanic Acid','antibiotic',6221001100052,'AUG-1G-14',148.00,180.00,50,20,'2027-06-30','GSK','14 tablets',true),
  ('m09','Concor 5 mg','Bisoprolol Fumarate','cardio',6221001100090,'CON-5-30',76.00,95.00,64,25,'2028-02-29','Merck','30 tablets',true),
  ('m18','Congestal','Paracetamol + Pseudoephedrine','resp',6221001100182,'CONG-20',36.00,45.00,95,30,'2027-04-30','Novartis','20 tablets',true),
  ('m22','Motilium 10 mg','Domperidone','gastro',6221001100229,'MOT-10-30',55.00,66.00,22,25,'2027-01-31','Janssen','30 tablets',true),
  ('m23','Antinal','Nifuroxazide','gastro',6221001100236,'ANT-24',43.00,52.00,128,40,'2028-07-31','Amoun','24 capsules',true),
  ('m25','Vitamin D3 50000 IU','Cholecalciferol','vitamin',6221001100250,'VD3-50K-8',98.00,120.00,88,30,'2028-08-31','EVA Pharma','8 capsules',true),
  ('m26','Feroglobin B12','Iron + Folic Acid','vitamin',6221001100267,'FER-B12-30',132.00,165.00,57,20,'2027-06-30','Vitabiotics','30 capsules',true),
  ('m27','Omega 3 Fish Oil','Omega-3 Fatty Acids','vitamin',6221001100274,'OMG-3-30',236.00,290.00,19,20,'2027-03-31','Puritan','30 softgels',true),
  ('m28','Vitamin C 1000 Effervescent','Ascorbic Acid','vitamin',6221001100281,'VTC-1000-20',108.00,135.00,0,20,'2027-12-31','EVA Pharma','20 tablets',true),
  ('m30','Fucidin Cream','Fusidic Acid','firstaid',6221001100304,'FUC-CRM-15',78.00,95.00,26,15,'2027-05-31','Leo Pharma','15 g',true),
  ('m32','Cetaphil Cleanser','Gentle Skin Cleanser','skin',6221001100328,'CET-CLN-200',265.00,320.00,15,10,'2028-04-30','Galderma','200 ml',true),
  ('m33','Eucerin Sun SPF50','Sunscreen','skin',6221001100335,'EUC-SUN-50',540.00,640.00,10,8,'2027-08-31','Beiersdorf','50 ml',true),
  ('m34','Panthenol Cream','Dexpanthenol','skin',6221001100342,'PAN-CRM-50',68.00,85.00,73,25,'2028-02-29','Bayer','50 g',true),
  ('m35','Sudocrem','Zinc Oxide','baby',6221001100359,'SUD-125',142.00,175.00,29,12,'2028-10-31','Teva','125 g',true),
  ('m36','Nan 2 Baby Formula','Follow-on Formula','baby',6221001100366,'NAN-2-400',258.00,310.00,34,15,'2027-07-31','Nestlé','400 g',true),
  ('m37','Pampers Size 3','Baby Diapers','baby',6221001100373,'PAM-3-68',288.00,340.00,21,10,'2029-03-31','P&G','68 pieces',true),
  ('m38','Johnson Baby Shampoo','Baby Shampoo','baby',6221001100380,'JOH-SHM-500',172.00,210.00,15,10,'2028-11-30','J&J','500 ml',true)
on conflict (id) do update set
  name = excluded.name, generic = excluded.generic, cat = excluded.cat,
  barcode = excluded.barcode, sku = excluded.sku, buy = excluded.buy, sell = excluded.sell,
  mfr = excluded.mfr, form = excluded.form;

-- 2. One opening batch for every catalogue medicine that has no batch yet, so the FEFO
--    allocation and the expiry views have stock to work with.
insert into pharmacy.medicine_batches
  (id, medicine_id, batch_number, expiry_date, initial_quantity, available_quantity, unit_cost, selling_price, status)
select 'ob' || md5(m.id), m.id, 'OPENING', m.expiry, m.qty, m.qty, m.buy, m.sell,
       case when m.qty > 0 then 'Active' else 'Depleted' end
  from pharmacy.medicines m
 where m.id in ('m01','m05','m09','m18','m22','m23','m25','m26','m27','m28','m30','m32','m33','m34','m35','m36','m37','m38')
   and not exists (select 1 from pharmacy.medicine_batches b where b.medicine_id = m.id);

-- 3. The matching opening movement, so the ledger invariant holds from the first row:
--    the sum of a medicine's movements equals its quantity.
insert into pharmacy.stock_movements
  (medicine_id, movement_type, qty_change, qty_before, qty_after, reference_type, reference_id, reason)
select m.id, 'OPENING_BALANCE', m.qty, 0, m.qty, 'migration', 'storefront-catalog',
       'Synthetic opening balance for the demo storefront catalogue'
  from pharmacy.medicines m
 where m.id in ('m01','m05','m09','m18','m22','m23','m25','m26','m27','m28','m30','m32','m33','m34','m35','m36','m37','m38')
   and m.qty > 0
   and not exists (select 1 from pharmacy.stock_movements s where s.medicine_id = m.id);

-- 4. The catalogue itself. Presentation fields are reset on re-run; nothing is deleted.
insert into pharmacy.store_products
  (id,medicine_id,name_ar,brand,size,form,cat,price,tags,active,rating,rating_count,compare_at_price,created_at) values
  ('p1','m01','بنادول اكسترا','جلاكسو','٢٤ قرص','أقراص','otc',78.00,'صداع مسكن خافض حرارة برد',true,4.7,212,95.00,'2026-11-24T17:18:03Z'),
  ('p10','m33','واقي شمس يوسيرين SPF 50','يوسيرين','٥٠ مل','كريم ومرهم','skin',640.00,'شمس حماية تفتيح',true,4.6,143,770.00,'2026-12-03T17:18:03Z'),
  ('p11','m34','كريم بانثينول','باير','٥٠ جم','كريم ومرهم','skin',85.00,'ترطيب جفاف كريم',true,4.9,331,null,'2026-12-04T17:18:03Z'),
  ('p12',null,'سيروم فيتامين سي','ذا أورديناري','٣٠ مل','كريم ومرهم','skin',450.00,'تفتيح سيروم بشرة',true,4.4,86,null,'2026-12-05T17:18:03Z'),
  ('p13','m37','حفاضات بيبي جوي مقاس ٣','بيبي جوي','٦٨ حفاضة','مستلزمات وأجهزة','baby',340.00,'حفاضات أطفال',true,4.7,198,410.00,'2026-12-06T17:18:03Z'),
  ('p14','m36','لبن نان ٢','نستله','٤٠٠ جم','مساحيق','baby',310.00,'لبن أطفال رضاعة',true,4.6,241,370.00,'2026-12-07T17:18:03Z'),
  ('p15','m35','كريم سودو للحفاض','سودو','١٢٥ جم','كريم ومرهم','baby',175.00,'التهاب حفاض كريم طفل',true,4.8,275,null,'2026-12-08T17:18:03Z'),
  ('p16','m38','شامبو جونسون للأطفال','جونسون','٥٠٠ مل','سوائل ونقط','baby',210.00,'شامبو أطفال شعر',true,4.3,64,null,'2026-12-09T17:18:03Z'),
  ('p17','m28','فيتامين سي ١٠٠٠ فوار','Biofar','٢٠ قرص','أقراص','vit',135.00,'فيتامين سي مناعة',true,4.0,19,null,'2026-12-10T17:18:03Z'),
  ('p18','m25','فيتامين د ٥٠٠٠٠','Hi-D','٨ كبسولات','كبسولات','vit',120.00,'فيتامين د عضم مناعة',true,4.5,112,145.00,'2026-12-11T17:18:03Z'),
  ('p19','m27','أوميجا ٣','NOW','٣٠ كبسولة','كبسولات','vit',290.00,'أوميجا زيت سمك قلب',true,4.4,73,350.00,'2026-12-12T17:18:03Z'),
  ('p2','m18','كونجستال','نوفارتس','٢٠ قرص','أقراص','otc',45.00,'رشح برد حساسية زكام',true,4.5,168,55.00,'2026-11-25T17:18:03Z'),
  ('p20','m26','فيروجلوبين حديد','Vitabiotics','٣٠ كبسولة','كبسولات','vit',165.00,'حديد أنيميا',true,4.6,154,null,'2026-12-13T17:18:03Z'),
  ('p21',null,'جهاز قياس ضغط رقمي','أومرون','جهاز','مستلزمات وأجهزة','supply',1250.00,'ضغط جهاز قياس',true,4.2,41,1500.00,'2026-12-14T17:18:03Z'),
  ('p22',null,'جهاز قياس سكر + ٥٠ شريط','أكيوتشيك','طقم','مستلزمات وأجهزة','supply',850.00,'سكر جهاز شرايط',true,4.3,28,null,'2026-12-15T17:18:03Z'),
  ('p23',null,'كمامات طبية','ميديكال','٥٠ كمامة','مستلزمات وأجهزة','supply',75.00,'كمامات وقاية',true,4.5,96,null,'2026-12-16T17:18:03Z'),
  ('p24',null,'شاش طبي ولاصق','ميديكال','طقم','مستلزمات وأجهزة','supply',40.00,'شاش جروح لاصق',true,4.1,33,50.00,'2026-12-17T17:18:03Z'),
  ('p25',null,'محلول معالجة الجفاف','أوراسال','كيس','مساحيق','supply',15.00,'جفاف إسهال محلول',true,4.4,51,null,'2026-12-18T17:18:03Z'),
  ('p3','m23','أنتينال','أفنتيس','٢٤ كبسولة','كبسولات','otc',52.00,'إسهال مغص بكتيريا',true,4.3,74,null,'2026-11-26T17:18:03Z'),
  ('p4','m22','موتيليوم','Janssen','٣٠ قرص','أقراص','otc',66.00,'غثيان قيء قولون',true,4.6,91,null,'2026-11-27T17:18:03Z'),
  ('p5','m30','فوسيدين مرهم','ليديرم','١٥ جم','كريم ومرهم','otc',95.00,'جروح حروق التهاب جلد',true,4.2,38,null,'2026-11-28T17:18:03Z'),
  ('p6',null,'أوتريفين نقط أنف','جي إس كي','١٠ مل','سوائل ونقط','otc',92.00,'زكام انسداد أنف حساسية',true,4.4,126,110.00,'2026-11-29T17:18:03Z'),
  ('p7','m05','أوجمنتين ١ جم','جلاكسو','١٤ قرص','أقراص','otc',180.00,'مضاد حيوي التهاب',true,4.1,22,null,'2026-11-30T17:18:03Z'),
  ('p8','m09','كونكور ٥ مجم','Merck','٣٠ قرص','أقراص','otc',95.00,'ضغط قلب',true,4.8,304,null,'2026-12-01T17:18:03Z'),
  ('p9','m32','غسول سيتافيل','سيتافيل','٢٠٠ مل','سوائل ونقط','skin',320.00,'بشرة حساسة جفاف غسول',true,4.5,57,null,'2026-12-02T17:18:03Z')
on conflict (id) do update set
  medicine_id = excluded.medicine_id, name_ar = excluded.name_ar, brand = excluded.brand,
  size = excluded.size, form = excluded.form, cat = excluded.cat, price = excluded.price,
  tags = excluded.tags, active = excluded.active, rating = excluded.rating,
  rating_count = excluded.rating_count, compare_at_price = excluded.compare_at_price,
  created_at = excluded.created_at;

-- 5. db/seed.sql's three synthetic placeholder products stay in the database for the
--    admin demo but are hidden from the shop, so a rebuilt storefront shows exactly the
--    25 catalogue products that are live. Nothing is deleted.
update pharmacy.store_products set active = false where id like 'local-%' and active;

commit;
