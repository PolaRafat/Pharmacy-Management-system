-- Pharmacy demo: PostgreSQL schema
-- Run against an empty development database.

create schema if not exists pharmacy;

create sequence if not exists pharmacy.activity_id_seq;
create sequence if not exists pharmacy.customer_phone_codes_id_seq;
create sequence if not exists pharmacy.invoice_items_id_seq;
create sequence if not exists pharmacy.login_attempts_id_seq;
create sequence if not exists pharmacy.order_items_id_seq;
create sequence if not exists pharmacy.purchase_items_id_seq;
create sequence if not exists pharmacy.stock_movements_id_seq;
create sequence if not exists pharmacy.users_id_seq;
create sequence if not exists pharmacy.invoice_no_seq start with 1001;
create sequence if not exists pharmacy.order_no_seq start with 1001;

create table pharmacy.activity (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  created_at timestamp with time zone default now() not null,
  kind text not null,
  text_en text not null,
  text_ar text not null
);

create table pharmacy.categories (
  id text not null,
  name_en text not null,
  name_ar text not null
);

create table pharmacy.customer_addresses (
  id text not null,
  customer_id text not null,
  label text,
  line1 text not null,
  area text,
  city text,
  phone text,
  notes text,
  is_default boolean default false not null,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.customer_phone_codes (
  id bigint default nextval('pharmacy.customer_phone_codes_id_seq'::regclass) not null,
  phone text not null,
  code_hash text not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.customer_sessions (
  id text not null,
  customer_id text not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone not null
);

create table pharmacy.customers (
  id text not null,
  name text not null,
  phone text,
  email text,
  notes text,
  created_at timestamp with time zone default now() not null,
  name_ar text,
  password_hash text,
  phone_verified boolean default false not null,
  verified_at timestamp with time zone,
  origin text default 'pharmacy'::text not null,
  phone_hash text
);

create table pharmacy.invoice_items (
  id bigint default nextval('pharmacy.invoice_items_id_seq'::regclass) not null,
  invoice_id text not null,
  medicine_id text,
  name text not null,
  qty integer not null,
  price numeric(12,2) not null,
  prescription boolean default false not null,
  indications text,
  line_total numeric(12,2) not null
);

create table pharmacy.invoices (
  id text not null,
  no text not null,
  customer_id text,
  user_id integer,
  created_at timestamp with time zone default now() not null,
  payment text default 'Cash'::text not null,
  status text default 'Paid'::text not null,
  subtotal numeric(12,2) default 0 not null,
  discount numeric(12,2) default 0 not null,
  vat numeric(12,2) default 0 not null,
  total numeric(12,2) default 0 not null
);

create table pharmacy.login_attempts (
  id bigint default nextval('pharmacy.login_attempts_id_seq'::regclass) not null,
  kind text not null,
  key text not null,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.medicine_batches (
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
  updated_at timestamp with time zone default now() not null
);

create table pharmacy.medicines (
  id text not null,
  name text not null,
  generic text,
  cat text,
  barcode text,
  sku text,
  buy numeric(12,2) default 0 not null,
  sell numeric(12,2) default 0 not null,
  qty integer default 0 not null,
  min integer default 0 not null,
  expiry date,
  mfr text,
  form text,
  active boolean default true not null,
  updated_at timestamp with time zone default now() not null
);

create table pharmacy.order_items (
  id bigint default nextval('pharmacy.order_items_id_seq'::regclass) not null,
  order_id text not null,
  product_id text,
  medicine_id text,
  name text not null,
  price numeric(12,2) not null,
  qty integer not null,
  line_total numeric(12,2) not null
);

create table pharmacy.orders (
  id text not null,
  no text not null,
  customer_id text,
  customer_name text,
  phone text,
  address_line text,
  address_area text,
  address_city text,
  note text,
  subtotal numeric(12,2) default 0 not null,
  delivery_fee numeric(12,2) default 0 not null,
  total numeric(12,2) default 0 not null,
  payment text default 'cod'::text not null,
  status text default 'new'::text not null,
  delivery_slot timestamp with time zone,
  client_ref text,
  stock_moved boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table pharmacy.purchase_items (
  id bigint default nextval('pharmacy.purchase_items_id_seq'::regclass) not null,
  purchase_id text not null,
  medicine_id text,
  name text not null,
  qty integer not null,
  cost numeric(12,2) not null,
  batch_number text,
  expiry_date date,
  manufacture_date date,
  received_quantity integer default 0 not null,
  returned_quantity integer default 0 not null
);

create table pharmacy.purchases (
  id text not null,
  no text not null,
  supplier_id text,
  created_at date default CURRENT_DATE not null,
  expected date,
  status text default 'Pending'::text not null,
  total numeric(12,2) default 0 not null,
  paid numeric(12,2) default 0 not null,
  received_at timestamp with time zone,
  received_by integer
);

create table pharmacy.sessions (
  id text not null,
  user_id integer not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone not null
);

create table pharmacy.settings (
  key text not null,
  value jsonb not null
);

create table pharmacy.stock_movements (
  id bigint default nextval('pharmacy.stock_movements_id_seq'::regclass) not null,
  medicine_id text not null,
  movement_type text not null,
  qty_change integer not null,
  qty_before integer not null,
  qty_after integer not null,
  reference_type text,
  reference_id text,
  batch_id text,
  reason text,
  user_id integer,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.store_products (
  id text not null,
  medicine_id text,
  name_ar text not null,
  brand text,
  size text,
  form text,
  cat text,
  price numeric(12,2) not null,
  tags text,
  active boolean default true not null,
  rating numeric(2,1),
  rating_count integer,
  compare_at_price numeric(12,2),
  created_at timestamptz default now() not null
);

create table pharmacy.suppliers (
  id text not null,
  name text not null,
  contact text,
  phone text,
  email text,
  address text,
  terms text,
  balance numeric(12,2) default 0 not null,
  last_order date
);

create table pharmacy.users (
  id integer default nextval('pharmacy.users_id_seq'::regclass) not null,
  name text not null,
  email text not null,
  role text default 'Pharmacist'::text not null,
  password_hash text not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  name_ar text
);

create table pharmacy.sales_returns (
  id text not null,
  no text not null,
  invoice_id text not null,
  customer_id text,
  reason_code text not null,
  notes text,
  user_id integer,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.sales_return_items (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_id text not null,
  invoice_item_id bigint not null,
  medicine_id text,
  qty integer not null,
  unit_price numeric(12,2) not null,
  line_total numeric(12,2) not null,
  reason_code text not null,
  note text
);

create table pharmacy.sales_return_allocations (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_item_id bigint not null,
  batch_id text,
  qty integer not null,
  disposition text not null,
  quarantine_decision text,
  decided_by integer,
  decided_at timestamp with time zone
);

create table pharmacy.refunds (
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
  cancelled_at timestamp with time zone
);

create table pharmacy.supplier_payments (
  id text not null,
  no text not null,
  supplier_id text not null,
  amount numeric(12,2) not null,
  method text not null,
  reference text,
  notes text,
  purchase_id text,
  user_id integer,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.supplier_ledger_entries (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  supplier_id text not null,
  kind text not null,
  amount numeric(12,2) not null,
  reference_type text,
  reference_id text,
  note text,
  user_id integer,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.purchase_receipts (
  id text not null,
  no text not null,
  purchase_id text not null,
  reference text,
  received_at timestamp with time zone default now() not null,
  user_id integer,
  note text
);

create table pharmacy.purchase_receipt_items (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  receipt_id text not null,
  purchase_item_id bigint not null,
  qty integer not null,
  batch_id text,
  unit_cost numeric(12,2) not null,
  line_total numeric(12,2) not null
);

create table pharmacy.purchase_returns (
  id text not null,
  no text not null,
  purchase_id text not null,
  supplier_id text,
  reason_code text not null,
  notes text,
  total numeric(12,2) default 0 not null,
  user_id integer,
  created_at timestamp with time zone default now() not null
);

create table pharmacy.purchase_return_items (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_id text not null,
  purchase_item_id bigint not null,
  medicine_id text,
  qty integer not null,
  unit_cost numeric(12,2) not null,
  line_total numeric(12,2) not null
);

create table pharmacy.purchase_return_allocations (
  id bigint default nextval('pharmacy.activity_id_seq'::regclass) not null,
  return_item_id bigint not null,
  batch_id text not null,
  qty integer not null
);


alter table pharmacy.activity add constraint activity_pkey PRIMARY KEY (id);
alter table pharmacy.categories add constraint categories_pkey PRIMARY KEY (id);
alter table pharmacy.customer_addresses add constraint customer_addresses_pkey PRIMARY KEY (id);
alter table pharmacy.customer_phone_codes add constraint customer_phone_codes_pkey PRIMARY KEY (id);
alter table pharmacy.customer_sessions add constraint customer_sessions_pkey PRIMARY KEY (id);
alter table pharmacy.customers add constraint customers_pkey PRIMARY KEY (id);
alter table pharmacy.invoice_items add constraint invoice_items_pkey PRIMARY KEY (id);
alter table pharmacy.invoices add constraint invoices_pkey PRIMARY KEY (id);
alter table pharmacy.login_attempts add constraint login_attempts_pkey PRIMARY KEY (id);
alter table pharmacy.medicines add constraint medicines_pkey PRIMARY KEY (id);
alter table pharmacy.medicine_batches add constraint medicine_batches_pkey PRIMARY KEY (id);
alter table pharmacy.medicine_batches add constraint medicine_batches_medicine_batch_key UNIQUE (medicine_id, batch_number);
alter table pharmacy.order_items add constraint order_items_pkey PRIMARY KEY (id);
alter table pharmacy.orders add constraint orders_pkey PRIMARY KEY (id);
alter table pharmacy.purchase_items add constraint purchase_items_pkey PRIMARY KEY (id);
alter table pharmacy.purchases add constraint purchases_pkey PRIMARY KEY (id);
alter table pharmacy.sessions add constraint sessions_pkey PRIMARY KEY (id);
alter table pharmacy.settings add constraint settings_pkey PRIMARY KEY (key);
alter table pharmacy.store_products add constraint store_products_pkey PRIMARY KEY (id);
alter table pharmacy.stock_movements add constraint stock_movements_pkey PRIMARY KEY (id);
alter table pharmacy.suppliers add constraint suppliers_pkey PRIMARY KEY (id);
alter table pharmacy.users add constraint users_pkey PRIMARY KEY (id);
alter table pharmacy.invoices add constraint invoices_no_key UNIQUE (no);
alter table pharmacy.orders add constraint orders_no_key UNIQUE (no);
alter table pharmacy.purchases add constraint purchases_no_key UNIQUE (no);
alter table pharmacy.users add constraint users_email_key UNIQUE (email);


alter table pharmacy.customer_addresses add constraint customer_addresses_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES pharmacy.customers(id) ON DELETE CASCADE;
alter table pharmacy.customer_sessions add constraint customer_sessions_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES pharmacy.customers(id) ON DELETE CASCADE;
alter table pharmacy.invoice_items add constraint invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES pharmacy.invoices(id) ON DELETE CASCADE;
alter table pharmacy.invoice_items add constraint invoice_items_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.invoices add constraint invoices_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES pharmacy.customers(id);
alter table pharmacy.invoices add constraint invoices_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id);
alter table pharmacy.medicines add constraint medicines_cat_fkey FOREIGN KEY (cat) REFERENCES pharmacy.categories(id);
alter table pharmacy.order_items add constraint order_items_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.order_items add constraint order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES pharmacy.orders(id) ON DELETE CASCADE;
alter table pharmacy.orders add constraint orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES pharmacy.customers(id);
alter table pharmacy.purchase_items add constraint purchase_items_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.purchase_items add constraint purchase_items_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES pharmacy.purchases(id) ON DELETE CASCADE;
alter table pharmacy.purchases add constraint purchases_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES pharmacy.suppliers(id);
alter table pharmacy.sessions add constraint sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id) ON DELETE CASCADE;
alter table pharmacy.store_products add constraint store_products_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.stock_movements add constraint stock_movements_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.stock_movements add constraint stock_movements_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES pharmacy.medicine_batches(id);
alter table pharmacy.medicine_batches add constraint medicine_batches_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.medicine_batches add constraint medicine_batches_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES pharmacy.suppliers(id);
alter table pharmacy.medicine_batches add constraint medicine_batches_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES pharmacy.purchases(id);
alter table pharmacy.medicine_batches add constraint medicine_batches_quantity_check CHECK (initial_quantity >= 0 AND available_quantity >= 0);
alter table pharmacy.medicine_batches add constraint medicine_batches_cost_check CHECK (unit_cost >= 0 AND (selling_price IS NULL OR selling_price >= 0));
alter table pharmacy.medicine_batches add constraint medicine_batches_dates_check CHECK (expiry_date IS NULL OR manufacture_date IS NULL OR expiry_date >= manufacture_date);
alter table pharmacy.medicine_batches add constraint medicine_batches_status_check CHECK (status IN ('Active','Depleted','Withdrawn'));
alter table pharmacy.stock_movements add constraint stock_movements_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.purchases add constraint purchases_received_by_fkey FOREIGN KEY (received_by) REFERENCES pharmacy.users(id) ON DELETE SET NULL;

-- A movement is a signed change: positive adds stock, negative removes it. The
-- before/after pair must agree with the change and never go below zero, and the
-- type must be one the application knows. History stores the medicine id and the
-- reference as plain values, so removing an invoice, order or user never deletes it.
alter table pharmacy.stock_movements add constraint stock_movements_qty_change_check CHECK (qty_change <> 0);
alter table pharmacy.stock_movements add constraint stock_movements_qty_math_check CHECK (qty_after = qty_before + qty_change);
alter table pharmacy.stock_movements add constraint stock_movements_qty_positive_check CHECK (qty_before >= 0 AND qty_after >= 0);
alter table pharmacy.stock_movements add constraint stock_movements_type_check CHECK (movement_type IN ('PURCHASE_RECEIVED','POS_SALE','ONLINE_ORDER_ACCEPTED','ONLINE_ORDER_CANCELLED','MANUAL_ADJUSTMENT','CUSTOMER_RETURN','SUPPLIER_RETURN','STOCK_CORRECTION','OPENING_BALANCE'));

create index customers_phone_hash ON pharmacy.customers USING btree (phone_hash);
create index invoice_items_invoice_idx ON pharmacy.invoice_items USING btree (invoice_id);
create index invoices_created_idx ON pharmacy.invoices USING btree (created_at DESC);
create index login_attempts_lookup ON pharmacy.login_attempts USING btree (kind, key, created_at DESC);
create index medicines_barcode_idx ON pharmacy.medicines USING btree (barcode);
create index medicines_name_idx ON pharmacy.medicines USING btree (lower(name));
create index orders_status_idx ON pharmacy.orders USING btree (status, created_at DESC);
create index stock_movements_medicine_idx ON pharmacy.stock_movements USING btree (medicine_id, created_at DESC);
create index stock_movements_created_idx ON pharmacy.stock_movements USING btree (created_at DESC);
create index stock_movements_type_idx ON pharmacy.stock_movements USING btree (movement_type, created_at DESC);
create index stock_movements_reference_idx ON pharmacy.stock_movements USING btree (reference_type, reference_id);
create index stock_movements_batch_idx ON pharmacy.stock_movements USING btree (batch_id, created_at DESC);
create index medicine_batches_medicine_idx ON pharmacy.medicine_batches USING btree (medicine_id, expiry_date);
create index medicine_batches_expiry_idx ON pharmacy.medicine_batches USING btree (expiry_date, available_quantity);
create index medicine_batches_supplier_idx ON pharmacy.medicine_batches USING btree (supplier_id);
create index medicine_batches_purchase_idx ON pharmacy.medicine_batches USING btree (purchase_id);
create index medicine_batches_number_idx ON pharmacy.medicine_batches USING btree (lower(batch_number));
-- One movement of a given type per reference and batch (or per reference and
-- medicine for rows recorded before batches existed), so a retried sale, receipt
-- or cancellation cannot post the same stock change twice.
create unique index stock_movements_batch_unique ON pharmacy.stock_movements USING btree (movement_type, reference_type, reference_id, batch_id) WHERE reference_id IS NOT NULL AND batch_id IS NOT NULL;
create unique index stock_movements_reference_unique ON pharmacy.stock_movements USING btree (movement_type, reference_type, reference_id, medicine_id) WHERE reference_id IS NOT NULL AND batch_id IS NULL;

alter table pharmacy.sales_returns add constraint sales_returns_pkey PRIMARY KEY (id);
alter table pharmacy.sales_returns add constraint sales_returns_no_key UNIQUE (no);
alter table pharmacy.sales_return_items add constraint sales_return_items_pkey PRIMARY KEY (id);
alter table pharmacy.sales_return_allocations add constraint sales_return_allocations_pkey PRIMARY KEY (id);
alter table pharmacy.refunds add constraint refunds_pkey PRIMARY KEY (id);
alter table pharmacy.refunds add constraint refunds_no_key UNIQUE (no);
alter table pharmacy.supplier_payments add constraint supplier_payments_pkey PRIMARY KEY (id);
alter table pharmacy.supplier_payments add constraint supplier_payments_no_key UNIQUE (no);
alter table pharmacy.supplier_ledger_entries add constraint supplier_ledger_entries_pkey PRIMARY KEY (id);
alter table pharmacy.purchase_receipts add constraint purchase_receipts_pkey PRIMARY KEY (id);
alter table pharmacy.purchase_receipts add constraint purchase_receipts_no_key UNIQUE (no);
alter table pharmacy.purchase_receipt_items add constraint purchase_receipt_items_pkey PRIMARY KEY (id);
alter table pharmacy.purchase_returns add constraint purchase_returns_pkey PRIMARY KEY (id);
alter table pharmacy.purchase_returns add constraint purchase_returns_no_key UNIQUE (no);
alter table pharmacy.purchase_return_items add constraint purchase_return_items_pkey PRIMARY KEY (id);
alter table pharmacy.purchase_return_allocations add constraint purchase_return_allocations_pkey PRIMARY KEY (id);

alter table pharmacy.sales_returns add constraint sales_returns_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES pharmacy.invoices(id);
alter table pharmacy.sales_returns add constraint sales_returns_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES pharmacy.customers(id);
alter table pharmacy.sales_returns add constraint sales_returns_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.sales_return_items add constraint sales_return_items_return_id_fkey FOREIGN KEY (return_id) REFERENCES pharmacy.sales_returns(id);
alter table pharmacy.sales_return_items add constraint sales_return_items_invoice_item_id_fkey FOREIGN KEY (invoice_item_id) REFERENCES pharmacy.invoice_items(id);
alter table pharmacy.sales_return_items add constraint sales_return_items_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.sales_return_allocations add constraint sales_return_allocations_item_fkey FOREIGN KEY (return_item_id) REFERENCES pharmacy.sales_return_items(id);
alter table pharmacy.sales_return_allocations add constraint sales_return_allocations_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES pharmacy.medicine_batches(id);
alter table pharmacy.sales_return_allocations add constraint sales_return_allocations_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.refunds add constraint refunds_return_id_fkey FOREIGN KEY (return_id) REFERENCES pharmacy.sales_returns(id);
alter table pharmacy.refunds add constraint refunds_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES pharmacy.invoices(id);
alter table pharmacy.refunds add constraint refunds_created_by_fkey FOREIGN KEY (created_by) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.refunds add constraint refunds_completed_by_fkey FOREIGN KEY (completed_by) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.refunds add constraint refunds_cancelled_by_fkey FOREIGN KEY (cancelled_by) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.supplier_payments add constraint supplier_payments_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES pharmacy.suppliers(id);
alter table pharmacy.supplier_payments add constraint supplier_payments_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES pharmacy.purchases(id);
alter table pharmacy.supplier_payments add constraint supplier_payments_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.supplier_ledger_entries add constraint supplier_ledger_entries_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES pharmacy.suppliers(id);
alter table pharmacy.supplier_ledger_entries add constraint supplier_ledger_entries_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.purchase_receipts add constraint purchase_receipts_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES pharmacy.purchases(id);
alter table pharmacy.purchase_receipts add constraint purchase_receipts_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.purchase_receipt_items add constraint purchase_receipt_items_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES pharmacy.purchase_receipts(id);
alter table pharmacy.purchase_receipt_items add constraint purchase_receipt_items_purchase_item_id_fkey FOREIGN KEY (purchase_item_id) REFERENCES pharmacy.purchase_items(id);
alter table pharmacy.purchase_receipt_items add constraint purchase_receipt_items_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES pharmacy.medicine_batches(id);
alter table pharmacy.purchase_returns add constraint purchase_returns_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES pharmacy.purchases(id);
alter table pharmacy.purchase_returns add constraint purchase_returns_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES pharmacy.suppliers(id);
alter table pharmacy.purchase_returns add constraint purchase_returns_user_id_fkey FOREIGN KEY (user_id) REFERENCES pharmacy.users(id) ON DELETE SET NULL;
alter table pharmacy.purchase_return_items add constraint purchase_return_items_return_id_fkey FOREIGN KEY (return_id) REFERENCES pharmacy.purchase_returns(id);
alter table pharmacy.purchase_return_items add constraint purchase_return_items_purchase_item_id_fkey FOREIGN KEY (purchase_item_id) REFERENCES pharmacy.purchase_items(id);
alter table pharmacy.purchase_return_items add constraint purchase_return_items_medicine_id_fkey FOREIGN KEY (medicine_id) REFERENCES pharmacy.medicines(id);
alter table pharmacy.purchase_return_allocations add constraint purchase_return_allocations_item_fkey FOREIGN KEY (return_item_id) REFERENCES pharmacy.purchase_return_items(id);
alter table pharmacy.purchase_return_allocations add constraint purchase_return_allocations_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES pharmacy.medicine_batches(id);

alter table pharmacy.sales_return_items add constraint sales_return_items_qty_check CHECK (qty > 0);
alter table pharmacy.sales_return_allocations add constraint sales_return_allocations_qty_check CHECK (qty > 0);
alter table pharmacy.sales_return_allocations add constraint sales_return_allocations_disposition_check CHECK (disposition IN ('resellable','damaged','expired','quarantined'));
alter table pharmacy.sales_return_allocations add constraint sales_return_allocations_decision_check CHECK (quarantine_decision IS NULL OR quarantine_decision IN ('restocked','destroyed'));
alter table pharmacy.refunds add constraint refunds_amount_check CHECK (amount > 0);
alter table pharmacy.refunds add constraint refunds_method_check CHECK (method IN ('Cash','Card','Wallet'));
alter table pharmacy.refunds add constraint refunds_status_check CHECK (status IN ('Pending','Completed','Failed','Cancelled'));
alter table pharmacy.supplier_payments add constraint supplier_payments_amount_check CHECK (amount > 0);
alter table pharmacy.supplier_payments add constraint supplier_payments_method_check CHECK (method IN ('Cash','Bank transfer','Card','Other'));
alter table pharmacy.supplier_ledger_entries add constraint supplier_ledger_entries_kind_check CHECK (kind IN ('OPENING','PURCHASE_RECEIVED','SUPPLIER_PAYMENT','PURCHASE_RETURN','ADJUSTMENT'));
alter table pharmacy.purchase_items add constraint purchase_items_received_check CHECK (received_quantity >= 0);
alter table pharmacy.purchase_items add constraint purchase_items_returned_check CHECK (returned_quantity >= 0);
alter table pharmacy.purchase_receipt_items add constraint purchase_receipt_items_qty_check CHECK (qty > 0);
alter table pharmacy.purchase_return_items add constraint purchase_return_items_qty_check CHECK (qty > 0);
alter table pharmacy.purchase_return_allocations add constraint purchase_return_allocations_qty_check CHECK (qty > 0);

create index sales_returns_invoice_idx ON pharmacy.sales_returns USING btree (invoice_id, created_at DESC);
create index sales_returns_created_idx ON pharmacy.sales_returns USING btree (created_at DESC);
create index sales_return_items_return_idx ON pharmacy.sales_return_items USING btree (return_id);
create index sales_return_items_invoice_item_idx ON pharmacy.sales_return_items USING btree (invoice_item_id);
create index sales_return_allocations_item_idx ON pharmacy.sales_return_allocations USING btree (return_item_id);
create index refunds_return_idx ON pharmacy.refunds USING btree (return_id);
create index refunds_status_idx ON pharmacy.refunds USING btree (status, created_at DESC);
create unique index refunds_pending_unique ON pharmacy.refunds USING btree (return_id) WHERE status = 'Pending';
create index supplier_payments_supplier_idx ON pharmacy.supplier_payments USING btree (supplier_id, created_at DESC);
create index supplier_ledger_supplier_idx ON pharmacy.supplier_ledger_entries USING btree (supplier_id, created_at);
create unique index supplier_ledger_source_unique ON pharmacy.supplier_ledger_entries USING btree (kind, reference_type, reference_id) WHERE reference_id IS NOT NULL;
create index purchase_receipts_purchase_idx ON pharmacy.purchase_receipts USING btree (purchase_id, received_at);
create unique index purchase_receipts_reference_unique ON pharmacy.purchase_receipts USING btree (purchase_id, reference) WHERE reference IS NOT NULL;
create unique index supplier_payments_reference_unique ON pharmacy.supplier_payments USING btree (supplier_id, reference) WHERE reference IS NOT NULL;
create index purchase_receipt_items_receipt_idx ON pharmacy.purchase_receipt_items USING btree (receipt_id);
create index purchase_receipt_items_item_idx ON pharmacy.purchase_receipt_items USING btree (purchase_item_id);
create index purchase_returns_purchase_idx ON pharmacy.purchase_returns USING btree (purchase_id, created_at DESC);
create index purchase_return_items_return_idx ON pharmacy.purchase_return_items USING btree (return_id);
create index purchase_return_allocations_item_idx ON pharmacy.purchase_return_allocations USING btree (return_item_id);

create table if not exists pharmacy.assistant_messages (
  id bigint generated by default as identity primary key,
  session_id text not null,
  ip_hash text,
  role text not null check (role in ('user','assistant')),
  text text not null,
  handoff text,
  product_ids text[],
  flagged boolean not null default false,
  created_at timestamp with time zone not null default now()
);
