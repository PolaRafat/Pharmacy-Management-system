-- Migration 0005: storefront dosage form
--
-- Run after 0004, against an existing database, before deploying the code that uses it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0005_store_products_form.sql
--
-- Additive only: one nullable column on store_products plus a backfill of the demo
-- catalogue. No product, price, order, invoice, batch or movement is changed or deleted,
-- and no column is dropped. Safe to re-run.
--
-- `form` is the dosage form shown in the shop filter sidebar (أقراص، كبسولات، …).
-- The values below are assigned per demo product from the form actually written on that
-- product (its size text and name), so the filter answers real rows rather than a
-- decorative list. Products left without a form simply do not appear under that filter.

begin;

alter table pharmacy.store_products
  add column if not exists form text;

update pharmacy.store_products as p
   set form = v.form
  from (values
    ('p1','أقراص'), ('p2','أقراص'), ('p4','أقراص'), ('p7','أقراص'), ('p8','أقراص'), ('p17','أقراص'),
    ('p3','كبسولات'), ('p18','كبسولات'), ('p19','كبسولات'), ('p20','كبسولات'),
    ('p5','كريم ومرهم'), ('p10','كريم ومرهم'), ('p11','كريم ومرهم'), ('p12','كريم ومرهم'), ('p15','كريم ومرهم'),
    ('p6','سوائل ونقط'), ('p9','سوائل ونقط'), ('p16','سوائل ونقط'),
    ('p14','مساحيق'), ('p25','مساحيق'),
    ('p13','مستلزمات وأجهزة'), ('p21','مستلزمات وأجهزة'), ('p22','مستلزمات وأجهزة'),
    ('p23','مستلزمات وأجهزة'), ('p24','مستلزمات وأجهزة')
  ) as v(id, form)
 where p.id = v.id;

create index if not exists store_products_form_idx on pharmacy.store_products (form);

commit;
