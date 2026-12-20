-- Migration 0007: a delivery slot the customer can see and move
--
-- Run after 0006, against an existing database, before deploying the code that uses it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0007_order_delivery_slot.sql
--
-- Adds one nullable column. Existing orders keep it empty, and the storefront falls back
-- to the standard delivery window from their creation time, so nothing has to be backfilled
-- and no order, item, price or stock row changes. Safe to re-run.

begin;

alter table pharmacy.orders add column if not exists delivery_slot timestamptz;

commit;
