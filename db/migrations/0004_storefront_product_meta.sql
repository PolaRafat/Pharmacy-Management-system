-- Migration 0004: storefront product metadata (rating, compare-at price, created_at)
--
-- Run after 0003, against an existing database, before deploying the code that uses it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0004_storefront_product_meta.sql
--
-- Additive only: three nullable columns plus one timestamptz, then a backfill of the
-- existing demo catalogue. No product, price, order, invoice, batch or movement is
-- changed or deleted, and no column is dropped. Safe to re-run.
--
-- The values written here are demo sample data, exactly like the rest of the demo
-- catalogue: ratings are illustrative, compare-at prices are an illustrative "was"
-- price for a subset, and created_at is staggered so "newest first" is stable.

begin;

alter table pharmacy.store_products
  add column if not exists rating numeric(2,1),
  add column if not exists rating_count integer,
  add column if not exists compare_at_price numeric(12,2),
  add column if not exists created_at timestamptz not null default now();

-- Illustrative ratings per demo product. Products not listed keep NULL, and the
-- storefront renders no stars for them.
update pharmacy.store_products as p
   set rating = v.rating,
       rating_count = v.reviews
  from (values
    ('p1',  4.7, 212), ('p2',  4.5, 168), ('p3',  4.3,  74), ('p4',  4.6,  91),
    ('p5',  4.2,  38), ('p6',  4.4, 126), ('p7',  4.1,  22), ('p8',  4.8, 304),
    ('p9',  4.5,  57), ('p10', 4.6, 143), ('p11', 4.9, 331), ('p12', 4.4,  86),
    ('p13', 4.7, 198), ('p14', 4.6, 241), ('p15', 4.8, 275), ('p16', 4.3,  64),
    ('p17', 4.0,  19), ('p18', 4.5, 112), ('p19', 4.4,  73), ('p20', 4.6, 154),
    ('p21', 4.2,  41), ('p22', 4.3,  28), ('p23', 4.5,  96), ('p24', 4.1,  33),
    ('p25', 4.4,  51)
  ) as v(id, rating, reviews)
 where p.id = v.id;

-- Illustrative "was" price for a subset, always higher than the current price.
update pharmacy.store_products as p
   set compare_at_price = greatest(p.price + 5, (round((p.price * 1.2) / 5) * 5))
 where p.id in ('p1', 'p2', 'p6', 'p10', 'p13', 'p14', 'p18', 'p19', 'p21', 'p24')
   and (p.compare_at_price is null or p.compare_at_price <= p.price);

-- Stagger created_at so "newest first" is a stable, deterministic order: p25 is the
-- newest, p1 the oldest, one day apart, all in the past.
update pharmacy.store_products as p
   set created_at = now() - ((26 - v.n) * interval '1 day')
  from (values
    ('p1',1),('p2',2),('p3',3),('p4',4),('p5',5),('p6',6),('p7',7),('p8',8),('p9',9),('p10',10),
    ('p11',11),('p12',12),('p13',13),('p14',14),('p15',15),('p16',16),('p17',17),('p18',18),('p19',19),('p20',20),
    ('p21',21),('p22',22),('p23',23),('p24',24),('p25',25)
  ) as v(id, n)
 where p.id = v.id;

create index if not exists store_products_created_at_idx on pharmacy.store_products (created_at desc);

commit;
