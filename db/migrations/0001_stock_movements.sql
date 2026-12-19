-- Migration 0001: stock movement ledger
--
-- Run once against an existing database, before deploying the code that uses it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0001_stock_movements.sql
--
-- Safe to re-run and safe on a live database:
--   * only creates a table, an index set and two nullable columns on purchases;
--   * never changes a medicine quantity, never deletes or rewrites a row;
--   * writes one OPENING_BALANCE movement per medicine that has stock, so the ledger
--     starts from a known baseline. That row records the quantity the pharmacy
--     already had when the feature was switched on; it is not reconstructed history
--     and it does not move stock. Medicines that already have movements are skipped.

begin;

create sequence if not exists pharmacy.stock_movements_id_seq;

create table if not exists pharmacy.stock_movements (
  id bigint default nextval('pharmacy.stock_movements_id_seq'::regclass) not null,
  medicine_id text not null,
  movement_type text not null,
  qty_change integer not null,
  qty_before integer not null,
  qty_after integer not null,
  reference_type text,
  reference_id text,
  reason text,
  user_id integer,
  created_at timestamp with time zone default now() not null,
  constraint stock_movements_pkey primary key (id),
  constraint stock_movements_medicine_id_fkey foreign key (medicine_id) references pharmacy.medicines(id),
  constraint stock_movements_user_id_fkey foreign key (user_id) references pharmacy.users(id) on delete set null,
  constraint stock_movements_qty_change_check check (qty_change <> 0),
  constraint stock_movements_qty_math_check check (qty_after = qty_before + qty_change),
  constraint stock_movements_qty_positive_check check (qty_before >= 0 and qty_after >= 0),
  constraint stock_movements_type_check check (movement_type in ('PURCHASE_RECEIVED','POS_SALE','ONLINE_ORDER_ACCEPTED','ONLINE_ORDER_CANCELLED','MANUAL_ADJUSTMENT','CUSTOMER_RETURN','SUPPLIER_RETURN','STOCK_CORRECTION','OPENING_BALANCE'))
);

create index if not exists stock_movements_medicine_idx on pharmacy.stock_movements using btree (medicine_id, created_at desc);
create index if not exists stock_movements_created_idx on pharmacy.stock_movements using btree (created_at desc);
create index if not exists stock_movements_type_idx on pharmacy.stock_movements using btree (movement_type, created_at desc);
create index if not exists stock_movements_reference_idx on pharmacy.stock_movements using btree (reference_type, reference_id);
create unique index if not exists stock_movements_reference_unique on pharmacy.stock_movements using btree (movement_type, reference_type, reference_id, medicine_id) where reference_id is not null;

alter table pharmacy.purchases add column if not exists received_at timestamp with time zone;
alter table pharmacy.purchases add column if not exists received_by integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'purchases_received_by_fkey'
       and conrelid = 'pharmacy.purchases'::regclass
  ) then
    alter table pharmacy.purchases
      add constraint purchases_received_by_fkey foreign key (received_by)
      references pharmacy.users(id) on delete set null;
  end if;
end $$;

insert into pharmacy.stock_movements
  (medicine_id, movement_type, qty_change, qty_before, qty_after, reference_type, reference_id, reason)
select m.id, 'OPENING_BALANCE', m.qty, 0, m.qty, 'migration', '0001_stock_movements',
       'Opening balance when stock movements were introduced'
  from pharmacy.medicines m
 where m.qty > 0
   and not exists (select 1 from pharmacy.stock_movements s where s.medicine_id = m.id);

commit;
