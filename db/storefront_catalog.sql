-- Demo storefront catalogue fixture
--
-- Restores the shop exactly as it is on the live demo: 50 storefront products, the
-- 43 medicines they link to, one opening batch and one opening stock movement per medicine.
-- Product photos live in the repo at public/photos/p1.jpg ... p50.jpg and are referenced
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
  ('m38','Johnson Baby Shampoo','Baby Shampoo','baby',6221001100380,'JOH-SHM-500',172.00,210.00,15,10,'2028-11-30','J&J','500 ml',true),
  ('m41','Cataflam 50 mg','Diclofenac Potassium','analgesic',6221001100412,'CAT-50-20',48.00,60.00,70,25,'2028-06-30','Novartis','20 tablets',true),
  ('m42','Brufen 600 mg','Ibuprofen','analgesic',6221001100429,'BRU-600-30',76.00,95.00,55,20,'2028-03-31','Abbott','30 tablets',true),
  ('m43','Zyrtec 10 mg','Cetirizine','resp',6221001100436,'ZYR-10-10',44.00,55.00,90,30,'2028-09-30','UCB','10 tablets',true),
  ('m44','Voltaren Emulgel 1%','Diclofenac Diethylamine','analgesic',6221001100443,'VOL-EMU-100',168.00,210.00,40,15,'2027-11-30','GSK','100 g',true),
  ('m45','Buscopan 10 mg','Hyoscine Butylbromide','gastro',6221001100450,'BUS-10-20',64.00,80.00,60,20,'2028-01-31','Boehringer Ingelheim','20 tablets',true),
  ('m46','Flagyl 500 mg','Metronidazole','antibiotic',6221001100467,'FLG-500-20',60.00,75.00,45,15,'2027-10-31','Sanofi','20 tablets',true),
  ('m47','Effaclar Duo+ M','Niacinamide + Salicylic Acid','skin',6221001100474,'EFF-DUO-40',496.00,620.00,28,10,'2028-07-31','La Roche-Posay','40 ml',true),
  ('m48','CeraVe Moisturising Cream','Ceramides + Hyaluronic Acid','skin',6221001100481,'CER-CRM-340',624.00,780.00,24,8,'2029-02-28','CeraVe','340 g',true),
  ('m49','Sensibio H2O','Micellar Water','skin',6221001100498,'BIO-SEN-500',760.00,950.00,18,6,'2029-04-30','Bioderma','500 ml',true),
  ('m50','Hydro Boost Water Gel','Hyaluronic Acid','skin',6221001100504,'NEU-HB-50',384.00,480.00,32,10,'2028-12-31','Neutrogena','50 ml',true),
  ('m51','Vaseline Jelly','Petrolatum','skin',6221001100511,'VAS-JEL-250',112.00,140.00,66,20,'2029-06-30','Vaseline','250 ml',true),
  ('m52','Dercos Anti-Dandruff Shampoo','Selenium DS','skin',6221001100528,'VIC-DER-200',552.00,690.00,26,8,'2028-05-31','Vichy','200 ml',true),
  ('m53','Centrum Adults','Multivitamin + Minerals','vitamin',6221001100535,'CEN-AD-30',256.00,320.00,52,18,'2028-08-31','Centrum','30 tablets',true),
  ('m54','Berocca Performance','Vitamin B Complex + C + Zinc','vitamin',6221001100542,'BER-PERF-30',304.00,380.00,44,15,'2028-10-31','Berocca','30 tablets',true),
  ('m55','Caltrate 600 + D','Calcium + Vitamin D3','vitamin',6221001100559,'CAL-600-60',192.00,240.00,48,16,'2028-11-30','Caltrate','60 tablets',true),
  ('m56','Zincovit','Multivitamin + Zinc','vitamin',6221001100566,'ZIN-30',168.00,210.00,58,20,'2028-09-30','Apex','30 tablets',true),
  ('m57','Neurobion','Vitamin B1 + B6 + B12','vitamin',6221001100573,'NEU-B-30',104.00,130.00,62,20,'2028-04-30','Merck','30 tablets',true),
  ('m58','Vitamin E 400 mg','Vitamin E','vitamin',6221001100580,'VTE-400-24',68.00,85.00,54,18,'2028-02-29','Pharco','24 capsules',true),
  ('m59','Pampers Baby-Dry Size 3','Disposable Diapers','baby',6221001100597,'PAM-BD-3-68',344.00,430.00,36,12,'2030-01-31','Pampers','68 diapers',true),
  ('m60','Bebelac 2','Follow-on Formula','baby',6221001100603,'BEB-2-400',240.00,300.00,42,15,'2027-12-31','Bebelac','400 g',true),
  ('m61','Johnson''s Baby Oil','Mineral Oil','baby',6221001100610,'JNJ-OIL-200',132.00,165.00,58,18,'2029-03-31','Johnson''s','200 ml',true),
  ('m62','Chicco Baby Wipes','Baby Wipes','baby',6221001100627,'CHI-WIP-72',76.00,95.00,74,24,'2029-08-31','Chicco','72 wipes',true),
  ('m63','Braun ThermoScan 7','Ear Thermometer','firstaid',6221001100634,'BRN-TS7',1160.00,1450.00,12,4,'2031-01-31','Braun','device',true),
  ('m64','Micropore Tape','Surgical Tape','firstaid',6221001100641,'3M-MIC-25',52.00,65.00,80,25,'2030-06-30','3M','2.5 cm x 5 m',true),
  ('m65','One Touch Select Strips','Blood Glucose Test Strips','diabetes',6221001100658,'OTS-STR-50',336.00,420.00,30,10,'2028-05-31','One Touch','50 strips',true)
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
 where m.id in ('m01','m05','m09','m18','m22','m23','m25','m26','m27','m28','m30','m32','m33','m34','m35','m36','m37','m38','m41','m42','m43','m44','m45','m46','m47','m48','m49','m50','m51','m52','m53','m54','m55','m56','m57','m58','m59','m60','m61','m62','m63','m64','m65')
   and not exists (select 1 from pharmacy.medicine_batches b where b.medicine_id = m.id);

-- 3. The matching opening movement, so the ledger invariant holds from the first row:
--    the sum of a medicine's movements equals its quantity.
insert into pharmacy.stock_movements
  (medicine_id, movement_type, qty_change, qty_before, qty_after, reference_type, reference_id, reason)
select m.id, 'OPENING_BALANCE', m.qty, 0, m.qty, 'migration', 'storefront-catalog',
       'Synthetic opening balance for the demo storefront catalogue'
  from pharmacy.medicines m
 where m.id in ('m01','m05','m09','m18','m22','m23','m25','m26','m27','m28','m30','m32','m33','m34','m35','m36','m37','m38','m41','m42','m43','m44','m45','m46','m47','m48','m49','m50','m51','m52','m53','m54','m55','m56','m57','m58','m59','m60','m61','m62','m63','m64','m65')
   and m.qty > 0
   and not exists (select 1 from pharmacy.stock_movements s where s.medicine_id = m.id);

-- 4. The catalogue itself. Presentation fields are reset on re-run; nothing is deleted.
insert into pharmacy.store_products
  (id,medicine_id,name_ar,brand,size,form,cat,price,tags,active,rating,rating_count,compare_at_price,created_at) values
  ('p1','m01','بنادول اكسترا','جلاكسو','٢٤ قرص','أقراص','otc',78.00,'صداع مسكن خافض حرارة برد',true,4.7,212,95.00,'2026-11-24T17:18:03Z'),
  ('p2','m18','كونجستال','نوفارتس','٢٠ قرص','أقراص','otc',45.00,'رشح برد حساسية زكام',true,4.5,168,55.00,'2026-11-25T17:18:03Z'),
  ('p3','m23','أنتينال','أفنتيس','٢٤ كبسولة','كبسولات','otc',52.00,'إسهال مغص بكتيريا',true,4.3,74,null,'2026-11-26T17:18:03Z'),
  ('p4','m22','موتيليوم','Janssen','٣٠ قرص','أقراص','otc',66.00,'غثيان قيء قولون',true,4.6,91,null,'2026-11-27T17:18:03Z'),
  ('p5','m30','فوسيدين مرهم','ليديرم','١٥ جم','كريم ومرهم','otc',95.00,'جروح حروق التهاب جلد',true,4.2,38,null,'2026-11-28T17:18:03Z'),
  ('p6',null,'أوتريفين نقط أنف','جي إس كي','١٠ مل','سوائل ونقط','otc',92.00,'زكام انسداد أنف حساسية',true,4.4,126,110.00,'2026-11-29T17:18:03Z'),
  ('p7','m05','أوجمنتين ١ جم','جلاكسو','١٤ قرص','أقراص','otc',180.00,'مضاد حيوي التهاب',true,4.1,22,null,'2026-11-30T17:18:03Z'),
  ('p8','m09','كونكور ٥ مجم','Merck','٣٠ قرص','أقراص','otc',95.00,'ضغط قلب',true,4.8,304,null,'2026-12-01T17:18:03Z'),
  ('p9','m32','غسول سيتافيل','سيتافيل','٢٠٠ مل','سوائل ونقط','skin',320.00,'بشرة حساسة جفاف غسول',true,4.5,57,null,'2026-12-02T17:18:03Z'),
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
  ('p20','m26','فيروجلوبين حديد','Vitabiotics','٣٠ كبسولة','كبسولات','vit',165.00,'حديد أنيميا',true,4.6,154,null,'2026-12-13T17:18:03Z'),
  ('p21',null,'جهاز قياس ضغط رقمي','أومرون','جهاز','مستلزمات وأجهزة','supply',1250.00,'ضغط جهاز قياس',true,4.2,41,1500.00,'2026-12-14T17:18:03Z'),
  ('p22',null,'جهاز قياس سكر + ٥٠ شريط','أكيوتشيك','طقم','مستلزمات وأجهزة','supply',850.00,'سكر جهاز شرايط',true,4.3,28,null,'2026-12-15T17:18:03Z'),
  ('p23',null,'كمامات طبية','ميديكال','٥٠ كمامة','مستلزمات وأجهزة','supply',75.00,'كمامات وقاية',true,4.5,96,null,'2026-12-16T17:18:03Z'),
  ('p24',null,'شاش طبي ولاصق','ميديكال','طقم','مستلزمات وأجهزة','supply',40.00,'شاش جروح لاصق',true,4.1,33,50.00,'2026-12-17T17:18:03Z'),
  ('p25',null,'محلول معالجة الجفاف','أوراسال','كيس','مساحيق','supply',15.00,'جفاف إسهال محلول',true,4.4,51,null,'2026-12-18T17:18:03Z'),
  ('p26','m41','كاتافلام ٥٠ مجم','نوفارتس','٢٠ قرص','أقراص','otc',60.00,'مسكن ألم التهاب أسنان',true,4.6,184,null,'2026-12-20T07:17:42Z'),
  ('p27','m42','بروفين ٦٠٠ مجم','أبوت','٣٠ قرص','أقراص','otc',95.00,'مسكن ألم صداع التهاب',true,4.5,142,null,'2026-12-20T07:17:42Z'),
  ('p28','m43','زيرتك ١٠ مجم','UCB','١٠ أقراص','أقراص','otc',55.00,'حساسية رشح حكة',true,4.7,236,null,'2026-12-20T07:17:42Z'),
  ('p29','m44','فولتارين إيمولجيل ١٪','جي إس كي','١٠٠ جم','كريم ومرهم','otc',210.00,'جل مسكن عضلات التهاب',true,4.6,168,240.00,'2026-12-20T07:17:42Z'),
  ('p30','m45','بوسكوبان ١٠ مجم','بوهرنجر إنجلهايم','٢٠ قرص','أقراص','otc',80.00,'مغص قولون تقلصات',true,4.4,121,null,'2026-12-20T07:17:42Z'),
  ('p31','m46','فلاجيل ٥٠٠ مجم','سانوفي','٢٠ قرص','أقراص','otc',75.00,'مضاد حيوي نزلة معوية',true,4.3,96,null,'2026-12-20T07:17:42Z'),
  ('p32','m47','إيفاكلار ديو+','لاروش بوزيه','٤٠ مل','كريم ومرهم','skin',620.00,'حبوب بشرة دهنية تفتيح',true,4.8,311,720.00,'2026-12-20T07:17:42Z'),
  ('p33','m48','كريم سيرافي المرطب','سيرافي','٣٤٠ جم','كريم ومرهم','skin',780.00,'ترطيب جفاف بشرة حساسة',true,4.9,402,null,'2026-12-20T07:17:42Z'),
  ('p34','m49','بيوديرما سينسيبيو ماء','بيوديرما','٥٠٠ مل','سوائل ونقط','skin',950.00,'ماء ميسيلار تنظيف مزيل مكياج',true,4.8,288,1050.00,'2026-12-20T07:17:42Z'),
  ('p35','m50','نيوتروجينا هيدرو بوست','نيوتروجينا','٥٠ مل','كريم ومرهم','skin',480.00,'ترطيب جل ماء بشرة',true,4.6,157,null,'2026-12-20T07:17:42Z'),
  ('p36','m51','فازلين جيلي مرطب','فازلين','٢٥٠ مل','كريم ومرهم','skin',140.00,'ترطيب جفاف شفايف',true,4.5,198,null,'2026-12-20T07:17:42Z'),
  ('p37','m52','شامبو فيشي ديركوس','فيشي','٢٠٠ مل','سوائل ونقط','skin',690.00,'قشرة شعر شامبو',true,4.6,143,null,'2026-12-20T07:17:42Z'),
  ('p38','m53','سنتروم للبالغين','Centrum','٣٠ قرص','أقراص','vit',320.00,'مالتي فيتامين مناعة طاقة',true,4.7,274,380.00,'2026-12-20T07:17:42Z'),
  ('p39','m54','بيروكا فوار','Berocca','٣٠ قرص','أقراص','vit',380.00,'فيتامين ب طاقة تركيز',true,4.5,186,null,'2026-12-20T07:17:42Z'),
  ('p40','m55','كالترات ٦٠٠ + د','Caltrate','٦٠ قرص','أقراص','vit',240.00,'كالسيوم عظام فيتامين د',true,4.6,164,null,'2026-12-20T07:17:42Z'),
  ('p41','m56','زينكوفيت','Apex','٣٠ قرص','أقراص','vit',210.00,'زنك مناعة فيتامينات',true,4.4,138,null,'2026-12-20T07:17:42Z'),
  ('p42','m57','نيوروبيون','Merck','٣٠ قرص','أقراص','vit',130.00,'أعصاب فيتامين ب تنميل',true,4.7,221,null,'2026-12-20T07:17:42Z'),
  ('p43','m58','فيتامين هـ ٤٠٠','فاركو','٢٤ كبسولة','كبسولات','vit',85.00,'فيتامين هـ مضاد أكسدة بشرة',true,4.3,104,null,'2026-12-20T07:17:42Z'),
  ('p44','m59','بامبرز بيبي دراي مقاس ٣','بامبرز','٦٨ حفاضة','مستلزمات وأجهزة','baby',430.00,'حفاضات أطفال مقاس ٣',true,4.8,356,480.00,'2026-12-20T07:17:42Z'),
  ('p45','m60','ببيلاك ٢','ببيلاك','٤٠٠ جم','مساحيق','baby',300.00,'لبن أطفال حليب متابعة',true,4.6,198,null,'2026-12-20T07:17:42Z'),
  ('p46','m61','زيت جونسون للأطفال','جونسون','٢٠٠ مل','سوائل ونقط','baby',165.00,'زيت أطفال ترطيب مساج',true,4.5,172,null,'2026-12-20T07:17:42Z'),
  ('p47','m62','مناديل شيكو المبللة','شيكو','٧٢ منديل','مستلزمات وأجهزة','baby',95.00,'مناديل مبللة أطفال تنظيف',true,4.4,146,null,'2026-12-20T07:17:42Z'),
  ('p48','m63','ميزان حرارة براون ثيرموسكان ٧','براون','جهاز','مستلزمات وأجهزة','supply',1450.00,'ترمومتر أذن حرارة جهاز',true,4.8,209,null,'2026-12-20T07:17:42Z'),
  ('p49','m64','لاصق طبي مايكروبور ٣ إم','3M','٢.٥ سم × ٥ م','مستلزمات وأجهزة','supply',65.00,'لاصق جرح شاش طبي',true,4.5,118,null,'2026-12-20T07:17:42Z'),
  ('p50','m65','شرائط قياس سكر ون تاتش','ون تاتش','٥٠ شريط','مستلزمات وأجهزة','supply',420.00,'شرائط سكر جهاز قياس',true,4.7,167,470.00,'2026-12-20T07:17:42Z')
on conflict (id) do update set
  medicine_id = excluded.medicine_id, name_ar = excluded.name_ar, brand = excluded.brand,
  size = excluded.size, form = excluded.form, cat = excluded.cat, price = excluded.price,
  tags = excluded.tags, active = excluded.active, rating = excluded.rating,
  rating_count = excluded.rating_count, compare_at_price = excluded.compare_at_price,
  created_at = excluded.created_at;

-- 5. db/seed.sql's three synthetic placeholder products stay in the database for the
--    admin demo but are hidden from the shop, so a rebuilt storefront shows exactly the
--    50 catalogue products that are live. Nothing is deleted.
update pharmacy.store_products set active = false where id like 'local-%' and active;

commit;
