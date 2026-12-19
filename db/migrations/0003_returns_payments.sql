-- Migration 0003: sales returns, refunds, supplier payments and purchase receipts
--
-- Run after 0002, against an existing database, before deploying the code that uses it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0003_returns_payments.sql
--
-- Safe to re-run and safe on a live database: it only creates tables, indexes and
-- constraints, adds two counters to purchase items, and gives every supplier one
-- clearly labelled OPENING ledger entry equal to the balance it already shows. No
-- invoice, purchase, payment, batch or movement is changed or deleted.

begin;

create table if not exists pharmacy.sales_returns (
  id text not null,
  no text not null,
  invoice_id text not null,
  customer_id text,
  reason_code text not null,
  notes text,
  user_id integer,
  created_at timestamp with time zone default now() not null,
  constraint sales_returns_pkey primary key (id),
  constraint sales_returns_no_key unique (no),
  constraint sales_returns_invoice_id_fkey foreign key (invoice_id) references pharmacy.invoices(id),
  constraint sales_returns_customer_id_fkey foreign key (customer_id) references pharmacy.customers(id),
  constraint sales_returns_user_id_fkey foreign key (user_id) references pharmacy.users(id) on delete set null
);

create table if not exists pharmacy.sales_return_items (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_id text not null,
  invoice_item_id bigint not null,
  medicine_id text,
  qty integer not null,
  unit_price numeric(12,2) not null,
  line_total numeric(12,2) not null,
  reason_code text not null,
  note text,
  constraint sales_return_items_pkey primary key (id),
  constraint sales_return_items_qty_check check (qty > 0),
  constraint sales_return_items_return_id_fkey foreign key (return_id) references pharmacy.sales_returns(id),
  constraint sales_return_items_invoice_item_id_fkey foreign key (invoice_item_id) references pharmacy.invoice_items(id),
  constraint sales_return_items_medicine_id_fkey foreign key (medicine_id) references pharmacy.medicines(id)
);

create table if not exists pharmacy.sales_return_allocations (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_item_id bigint not null,
  batch_id text,
  qty integer not null,
  disposition text not null,
  quarantine_decision text,
  decided_by integer,
  decided_at timestamp with time zone,
  constraint sales_return_allocations_pkey primary key (id),
  constraint sales_return_allocations_qty_check check (qty > 0),
  constraint sales_return_allocations_disposition_check check (disposition in ('resellable','damaged','expired','quarantined')),
  constraint sales_return_allocations_decision_check check (quarantine_decision is null or quarantine_decision in ('restocked','destroyed')),
  constraint sales_return_allocations_item_fkey foreign key (return_item_id) references pharmacy.sales_return_items(id),
  constraint sales_return_allocations_batch_id_fkey foreign key (batch_id) references pharmacy.medicine_batches(id),
  constraint sales_return_allocations_decided_by_fkey foreign key (decided_by) references pharmacy.users(id) on delete set null
);

create table if not exists pharmacy.refunds (
  id text not null,
  no text not null,
  return_id text not null,
  invoice_id text not null,
  amount numeric(12,2) not null,
  method text not null,
  status text default 'Pending'::text not null,
  reference text,
  note text,
  created_by integer,
  created_at timestamp with time zone default now() not null,
  completed_by integer,
  completed_at timestamp with time zone,
  cancelled_by integer,
  cancelled_at timestamp with time zone,
  constraint refunds_pkey primary key (id),
  constraint refunds_no_key unique (no),
  constraint refunds_amount_check check (amount > 0),
  constraint refunds_method_check check (method in ('Cash','Card','Wallet')),
  constraint refunds_status_check check (status in ('Pending','Completed','Failed','Cancelled')),
  constraint refunds_return_id_fkey foreign key (return_id) references pharmacy.sales_returns(id),
  constraint refunds_invoice_id_fkey foreign key (invoice_id) references pharmacy.invoices(id),
  constraint refunds_created_by_fkey foreign key (created_by) references pharmacy.users(id) on delete set null,
  constraint refunds_completed_by_fkey foreign key (completed_by) references pharmacy.users(id) on delete set null,
  constraint refunds_cancelled_by_fkey foreign key (cancelled_by) references pharmacy.users(id) on delete set null
);

create table if not exists pharmacy.supplier_payments (
  id text not null,
  no text not null,
  supplier_id text not null,
  amount numeric(12,2) not null,
  method text not null,
  reference text,
  notes text,
  purchase_id text,
  user_id integer,
  created_at timestamp with time zone default now() not null,
  constraint supplier_payments_pkey primary key (id),
  constraint supplier_payments_no_key unique (no),
  constraint supplier_payments_amount_check check (amount > 0),
  constraint supplier_payments_method_check check (method in ('Cash','Bank transfer','Card','Other')),
  constraint supplier_payments_supplier_id_fkey foreign key (supplier_id) references pharmacy.suppliers(id),
  constraint supplier_payments_purchase_id_fkey foreign key (purchase_id) references pharmacy.purchases(id),
  constraint supplier_payments_user_id_fkey foreign key (user_id) references pharmacy.users(id) on delete set null
);

create table if not exists pharmacy.supplier_ledger_entries (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  supplier_id text not null,
  kind text not null,
  amount numeric(12,2) not null,
  reference_type text,
  reference_id text,
  note text,
  user_id integer,
  created_at timestamp with time zone default now() not null,
  constraint supplier_ledger_entries_pkey primary key (id),
  constraint supplier_ledger_entries_kind_check check (kind in ('OPENING','PURCHASE_RECEIVED','SUPPLIER_PAYMENT','PURCHASE_RETURN','ADJUSTMENT')),
  constraint supplier_ledger_entries_supplier_id_fkey foreign key (supplier_id) references pharmacy.suppliers(id),
  constraint supplier_ledger_entries_user_id_fkey foreign key (user_id) references pharmacy.users(id) on delete set null
);

create table if not exists pharmacy.purchase_receipts (
  id text not null,
  no text not null,
  purchase_id text not null,
  reference text,
  received_at timestamp with time zone default now() not null,
  user_id integer,
  note text,
  constraint purchase_receipts_pkey primary key (id),
  constraint purchase_receipts_no_key unique (no),
  constraint purchase_receipts_purchase_id_fkey foreign key (purchase_id) references pharmacy.purchases(id),
  constraint purchase_receipts_user_id_fkey foreign key (user_id) references pharmacy.users(id) on delete set null
);

create table if not exists pharmacy.purchase_receipt_items (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  receipt_id text not null,
  purchase_item_id bigint not null,
  qty integer not null,
  batch_id text,
  unit_cost numeric(12,2) not null,
  line_total numeric(12,2) not null,
  constraint purchase_receipt_items_pkey primary key (id),
  constraint purchase_receipt_items_qty_check check (qty > 0),
  constraint purchase_receipt_items_receipt_id_fkey foreign key (receipt_id) references pharmacy.purchase_receipts(id),
  constraint purchase_receipt_items_purchase_item_id_fkey foreign key (purchase_item_id) references pharmacy.purchase_items(id),
  constraint purchase_receipt_items_batch_id_fkey foreign key (batch_id) references pharmacy.medicine_batches(id)
);

create table if not exists pharmacy.purchase_returns (
  id text not null,
  no text not null,
  purchase_id text not null,
  supplier_id text,
  reason_code text not null,
  notes text,
  total numeric(12,2) default 0 not null,
  user_id integer,
  created_at timestamp with time zone default now() not null,
  constraint purchase_returns_pkey primary key (id),
  constraint purchase_returns_no_key unique (no),
  constraint purchase_returns_purchase_id_fkey foreign key (purchase_id) references pharmacy.purchases(id),
  constraint purchase_returns_supplier_id_fkey foreign key (supplier_id) references pharmacy.suppliers(id),
  constraint purchase_returns_user_id_fkey foreign key (user_id) references pharmacy.users(id) on delete set null
);

create table if not exists pharmacy.purchase_return_items (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_id text not null,
  purchase_item_id bigint not null,
  medicine_id text,
  qty integer not null,
  unit_cost numeric(12,2) not null,
  line_total numeric(12,2) not null,
  constraint purchase_return_items_pkey primary key (id),
  constraint purchase_return_items_qty_check check (qty > 0),
  constraint purchase_return_items_return_id_fkey foreign key (return_id) references pharmacy.purchase_returns(id),
  constraint purchase_return_items_purchase_item_id_fkey foreign key (purchase_item_id) references pharmacy.purchase_items(id),
  constraint purchase_return_items_medicine_id_fkey foreign key (medicine_id) references pharmacy.medicines(id)
);

create table if not exists pharmacy.purchase_return_allocations (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_item_id bigint not null,
  batch_id text not null,
  qty integer not null,
  constraint purchase_return_allocations_pkey primary key (id),
  constraint purchase_return_allocations_qty_check check (qty > 0),
  constraint purchase_return_allocations_item_fkey foreign key (return_item_id) references pharmacy.purchase_return_items(id),
  constraint purchase_return_allocations_batch_id_fkey foreign key (batch_id) references pharmacy.medicine_batches(id)
);

alter table pharmacy.purchase_items add column if not exists received_quantity integer default 0 not null;
alter table pharmacy.purchase_items add column if not exists returned_quantity integer default 0 not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'purchase_items_received_check' and conrelid = 'pharmacy.purchase_items'::regclass) then
    alter table pharmacy.purchase_items add constraint purchase_items_received_check check (received_quantity >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'purchase_items_returned_check' and conrelid = 'pharmacy.purchase_items'::regclass) then
    alter table pharmacy.purchase_items add constraint purchase_items_returned_check check (returned_quantity >= 0);
  end if;
end $$;

create index if not exists sales_returns_invoice_idx on pharmacy.sales_returns using btree (invoice_id, created_at desc);
create index if not exists sales_returns_created_idx on pharmacy.sales_returns using btree (created_at desc);
create index if not exists sales_return_items_return_idx on pharmacy.sales_return_items using btree (return_id);
create index if not exists sales_return_items_invoice_item_idx on pharmacy.sales_return_items using btree (invoice_item_id);
create index if not exists sales_return_allocations_item_idx on pharmacy.sales_return_allocations using btree (return_item_id);
create index if not exists refunds_return_idx on pharmacy.refunds using btree (return_id);
create index if not exists refunds_status_idx on pharmacy.refunds using btree (status, created_at desc);
create unique index if not exists refunds_pending_unique on pharmacy.refunds using btree (return_id) where status = 'Pending';
create index if not exists supplier_payments_supplier_idx on pharmacy.supplier_payments using btree (supplier_id, created_at desc);
create index if not exists supplier_ledger_supplier_idx on pharmacy.supplier_ledger_entries using btree (supplier_id, created_at);
create unique index if not exists supplier_ledger_source_unique on pharmacy.supplier_ledger_entries using btree (kind, reference_type, reference_id) where reference_id is not null;
create index if not exists purchase_receipts_purchase_idx on pharmacy.purchase_receipts using btree (purchase_id, received_at);
create unique index if not exists purchase_receipts_reference_unique on pharmacy.purchase_receipts using btree (purchase_id, reference) where reference is not null;
create unique index if not exists supplier_payments_reference_unique on pharmacy.supplier_payments using btree (supplier_id, reference) where reference is not null;
create index if not exists purchase_receipt_items_receipt_idx on pharmacy.purchase_receipt_items using btree (receipt_id);
create index if not exists purchase_receipt_items_item_idx on pharmacy.purchase_receipt_items using btree (purchase_item_id);
create index if not exists purchase_returns_purchase_idx on pharmacy.purchase_returns using btree (purchase_id, created_at desc);
create index if not exists purchase_return_items_return_idx on pharmacy.purchase_return_items using btree (return_id);
create index if not exists purchase_return_allocations_item_idx on pharmacy.purchase_return_allocations using btree (return_item_id);

-- Purchases received before receipts existed have no receipt rows. Their received
-- quantity is recorded as what they already received, so a new delivery is measured
-- against the truth rather than against zero.
update pharmacy.purchase_items i
   set received_quantity = i.qty
  from pharmacy.purchases p
 where p.id = i.purchase_id and p.status = 'Received' and i.received_quantity = 0;

-- One opening entry per supplier, equal to the balance the pharmacy already shows,
-- so the ledger starts where the books are and nothing historical is rewritten.
insert into pharmacy.supplier_ledger_entries (supplier_id, kind, amount, reference_type, reference_id, note)
select s.id, 'OPENING', s.balance, 'migration', '0003_returns_payments:' || s.id,
       'Opening balance when the supplier ledger was introduced'
  from pharmacy.suppliers s
 where not exists (select 1 from pharmacy.supplier_ledger_entries e where e.supplier_id = s.id);

commit;
