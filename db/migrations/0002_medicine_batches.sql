-- Migration 0002: batch-level stock and expiry
--
-- Run once against an existing database, before deploying the code that uses it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0002_medicine_batches.sql
--
-- Safe to re-run and safe on a live database:
--   * only creates the batch table, its indexes and one nullable column on
--     stock_movements, and replaces one unique index with two narrower ones;
--   * never changes a medicine quantity, never deletes a row, never rewrites a
--     movement, and writes no new movement;
--   * gives every medicine one clearly labelled OPENING batch carrying the
--     quantity, cost and expiry it already had, so batch stock and medicine stock
--     start equal. The Phase 1 opening-balance movements already describe that
--     stock, so no second movement is created.

begin;

create table if not exists pharmacy.medicine_batches (
  id text not null,
  medicine_id text not null,
  batch_number text not null,
  supplier_id text,
  purchase_id text,
  manufacture_date date,
  expiry_date date,
  initial_quantity integer default 0 not null,
  available_quantity integer default 0 not null,
  unit_cost numeric(12,2) default 0 not null,
  selling_price numeric(12,2),
  status text default 'Active'::text not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint medicine_batches_pkey primary key (id),
  constraint medicine_batches_medicine_batch_key unique (medicine_id, batch_number),
  constraint medicine_batches_medicine_id_fkey foreign key (medicine_id) references pharmacy.medicines(id),
  constraint medicine_batches_supplier_id_fkey foreign key (supplier_id) references pharmacy.suppliers(id),
  constraint medicine_batches_purchase_id_fkey foreign key (purchase_id) references pharmacy.purchases(id),
  constraint medicine_batches_quantity_check check (initial_quantity >= 0 and available_quantity >= 0),
  constraint medicine_batches_cost_check check (unit_cost >= 0 and (selling_price is null or selling_price >= 0)),
  constraint medicine_batches_dates_check check (expiry_date is null or manufacture_date is null or expiry_date >= manufacture_date),
  constraint medicine_batches_status_check check (status in ('Active','Depleted','Withdrawn'))
);

create index if not exists medicine_batches_medicine_idx on pharmacy.medicine_batches using btree (medicine_id, expiry_date);
create index if not exists medicine_batches_expiry_idx on pharmacy.medicine_batches using btree (expiry_date, available_quantity);
create index if not exists medicine_batches_supplier_idx on pharmacy.medicine_batches using btree (supplier_id);
create index if not exists medicine_batches_purchase_idx on pharmacy.medicine_batches using btree (purchase_id);
create index if not exists medicine_batches_number_idx on pharmacy.medicine_batches using btree (lower(batch_number));

alter table pharmacy.stock_movements add column if not exists batch_id text;
alter table pharmacy.purchase_items add column if not exists batch_number text;
alter table pharmacy.purchase_items add column if not exists expiry_date date;
alter table pharmacy.purchase_items add column if not exists manufacture_date date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'stock_movements_batch_id_fkey'
       and conrelid = 'pharmacy.stock_movements'::regclass
  ) then
    alter table pharmacy.stock_movements
      add constraint stock_movements_batch_id_fkey foreign key (batch_id)
      references pharmacy.medicine_batches(id);
  end if;
end $$;

create index if not exists stock_movements_batch_idx on pharmacy.stock_movements using btree (batch_id, created_at desc);

-- Duplicate protection now has a batch dimension. Rows recorded before batches
-- keep their medicine-level rule.
drop index if exists pharmacy.stock_movements_reference_unique;
create unique index if not exists stock_movements_batch_unique on pharmacy.stock_movements using btree (movement_type, reference_type, reference_id, batch_id) where reference_id is not null and batch_id is not null;
create unique index if not exists stock_movements_reference_unique on pharmacy.stock_movements using btree (movement_type, reference_type, reference_id, medicine_id) where reference_id is not null and batch_id is null;

insert into pharmacy.medicine_batches
  (id, medicine_id, batch_number, expiry_date, initial_quantity, available_quantity, unit_cost, selling_price, status)
select 'ob' || md5(m.id), m.id, 'OPENING', m.expiry, m.qty, m.qty, m.buy, m.sell,
       case when m.qty > 0 then 'Active' else 'Depleted' end
  from pharmacy.medicines m
 where not exists (select 1 from pharmacy.medicine_batches b where b.medicine_id = m.id);

commit;
