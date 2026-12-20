-- Migration 0006: correct storefront brand names to the real manufacturers
--
-- Run after 0005, against an existing database, before deploying the code that uses it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0006_storefront_brands.sql
--
-- Six demo storefront products carried a wrong or invented brand name, so the label
-- under the packshot did not name the manufacturer of the pack shown. Each image is a
-- real packshot of a real brand, so the brand column now names that manufacturer:
--
--   p4  Motilium          -> Janssen
--   p8  Concor 5 mg       -> Merck
--   p17 Vitamin C 1000    -> Biofar
--   p18 Hi-D 50000 IU     -> Hi-D
--   p19 Omega 3           -> NOW
--   p20 Feroglobin        -> Vitabiotics
--
-- Only the brand column changes. Names, sizes, prices, ratings, compare-at prices,
-- categories, images and stock are untouched, and no row is added or deleted.
-- Safe to re-run: the updates are keyed by id and skip rows that already match.

begin;

update pharmacy.store_products as p
   set brand = v.brand
  from (values
    ('p4',  'Janssen'),
    ('p8',  'Merck'),
    ('p17', 'Biofar'),
    ('p18', 'Hi-D'),
    ('p19', 'NOW'),
    ('p20', 'Vitabiotics')
  ) as v(id, brand)
 where p.id = v.id
   and p.brand is distinct from v.brand;

commit;
