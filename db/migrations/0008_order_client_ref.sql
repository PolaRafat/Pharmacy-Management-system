-- Orders created by the storefront WhatsApp button carry a client reference so a
-- double click or a retried request cannot create two rows for one click.
alter table pharmacy.orders add column if not exists client_ref text;
create unique index if not exists orders_client_ref_key on pharmacy.orders (client_ref) where client_ref is not null;
