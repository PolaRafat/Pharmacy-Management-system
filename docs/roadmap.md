# Follow-up roadmap

Work inspected but not built in the stock-movement phase. Each item lists what exists today and what a safe implementation needs. Batches and expiry are done (migration `0002`). Ordered by how much the remaining gaps affect trust in the numbers.

## 1. Credit invoices and a payment ledger  _(done in Phase 3 for supplier-side ledgers; customer partial payments still open)_

Today: a credit sale is written with `invoices.status = 'Unpaid'` and nothing else. There is no amount-paid column, no due date and no way to settle an invoice, so "unpaid" only means "not paid at the counter". Eleven invoices created before this phase are `Credit` with status `Paid`; they are left untouched because a pharmacist may have settled them later. The correction statement for those rows, if ever wanted, is:

```sql
update pharmacy.invoices set status = 'Unpaid'
 where payment = 'Credit' and status = 'Paid'
   and id not in (select invoice_id from pharmacy.invoice_payments);
```

That statement needs the `invoice_payments` table below, so it cannot be run yet.

Needed: an `invoice_payments` table (invoice id, amount, method, staff, time), an endpoint to record a payment, `paid_amount` derived from it, statuses `Unpaid` / `Partially paid` / `Paid`, and a statement that derives status instead of storing it twice.

## 2. Stock reservation when an online order is placed

Today: stock is only taken when staff accept an order, so two customers can order the last box and the second acceptance fails. The catalogue shows live stock, but nothing holds it.

Needed: a `RESERVED` quantity per medicine (or a reservation row per order line), a timeout, release on cancel, conversion to `ONLINE_ORDER_ACCEPTED` on acceptance, and a decision on whether the storefront blocks or warns.

## 3. Audit log

Today: `pharmacy.activity` is a display feed with only `kind`, English text and Arabic text. It records no actor, entity, before/after values or address, and it is not append-only.

Needed: an append-only `audit_log` written in the same transaction as the change: actor, action, entity type and id, before/after JSON, IP, time. Staff, price, permission and invoice changes should all use it.

## 4. Customer returns and refunds  _(done in Phase 3)_

Today: `invoices.status` allows `Refunded` but nothing sets it; there is no return flow, and the `CUSTOMER_RETURN` movement type is reserved and unused. The ledger now records the batch behind every sold unit, so a future return can be pointed at the original batch instead of guessing; a returned item must go back only when it is still sellable, and never into expired stock.

Needed: a returns table per invoice line that references the movement (and so the batch) it reverses, a decision per line whether the item goes back to that batch (then a `CUSTOMER_RETURN` movement) or is written off (`STOCK_CORRECTION`), a refund record, and a credit note that does not edit the original invoice.

## 5. Customer phone verification

Today: `pharmacy.customer_phone_codes` exists (`phone`, `code_hash`, `expires_at`, `used_at`, `created_at`) but nothing writes or reads it. Registration sets `phone_verified = false` and no endpoint can change that, so the flag is honest but the flow does not exist. There is no SMS provider connected.

Needed: an issue endpoint with per-phone and per-IP rate limits, a six-digit code stored only as a hash with a short expiry and an attempt counter, a verify endpoint that marks `phone_verified` and `verified_at`, and a rule for what an unverified account may not do. Do not describe accounts as verified before this exists.

## 6. Supplier payments and purchase orders  _(done in Phase 3: ledger, payments, purchase returns, partial receiving)_

Today: `purchases.paid` exists but is never written; receiving adds the full total to `suppliers.balance`. There is no partial receiving even though `Partially received` appears as a legacy status.

Needed: a `supplier_payments` table allocated against purchases, a receive endpoint that accepts a subset of quantities, and a supplier statement. `purchases.received_by` and `received_at` already record who received a purchase and when.

## 7. Staff management  _(done in Phase 4: add, edit, roles, activate/deactivate, password reset)_

Today: `pharmacy.users` has role, active and password hash; the admin list is read-only. Staff are created by `db/create-demo-staff.mjs` or directly in the database.

Needed: create, deactivate and re-activate endpoints with role checks, a password reset that revokes sessions, protection against deactivating the last owner or yourself, and an audit entry per change.

## 8. Reporting  _(done in Phase 4: sales, profit and inventory reports with CSV export)_

Today: the dashboard shows five counters and the sales list; the legacy admin's charts were not ported.

Needed: date-range sales and margin, stock valuation, low-stock and expiry reports, per-staff sales, CSV export, and a clear separation between cash and credit totals. Reporting must read the movement ledger rather than recompute from invoices, so returns and adjustments are included.

## 9. Production payments and multi-branch

Payments: no gateway is connected. `payment` values are labels and online orders are cash on delivery. A real integration needs a provider, server-side amount checks, webhooks with idempotency, and reconciliation against `invoices`.

Multi-branch: every table assumes one location. Branches need a branch table, stock and movements per branch, orders routed to a branch, and staff scoped to their branch. The movement ledger is the right foundation: adding `branch_id` to movements and quantities is a smaller change than adding it to invoices alone.
