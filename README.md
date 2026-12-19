# Pharmacy Management | Next.js

**بالعربي:** نموذج صيدلية بواجهة متجر عربية ولوحة إدارة. تقدر تجرب السلة والطلب، وتشوف المخزون بيتغيّر لما الطلب يتقبل. البيانات والطلبات والمدفوعات كلها تجريبية.

[Storefront](https://pharmacy-next-ashy.vercel.app/) · [Staff sign-in](https://pharmacy-next-ashy.vercel.app/admin)

## What works

- Arabic right-to-left catalogue with search, category filters, stock badges and a cart.
- Phone/password account, checkout, and order history. No payment or delivery is made. The demo stores a masked phone and a lookup hash, a placeholder instead of an address, and no visitor-supplied name or notes. Do not use real details in the demo.
- Staff sign-in, role checks, order queue, inventory records, POS invoices, customers, suppliers, sales history and reports. Staff and settings lists are read-only; owners can change their own sign-in details. A supplier purchase is saved as pending and received later, once, by whoever takes delivery. A credit sale is stored as unpaid, never as paid. The shared staff demo account cannot change its password or the inventory prices. The legacy admin's bilingual interface and richer charts are not part of this version.
- Stock is tracked per batch with an expiry date, and sold first-expired-first-out. A medicine's quantity is the sum of its batches, so the storefront, the POS and the reports all agree with the ledger.
- Every stock change goes through one transactional inventory service and leaves a movement behind: POS sales, purchase receiving, order acceptance and cancellation, and manual counts. Each row keeps the quantity before and after, the reference, the staff member and the time. Stock cannot go negative, and the same sale, receipt or cancellation cannot be posted twice. The inventory view lists the history with filters and has an adjustment form that requires a reason.
- Accepting an order locks the order and the affected inventory rows inside a transaction. Repeating the same status does not move stock again. Cancelling an accepted order returns exactly the quantities it took. POS sales lock and check inventory before recording an invoice.

## Structure

Next.js App Router, React, strict TypeScript and Tailwind CSS. Server Components load the catalogue and staff views. Interactive client components call same-origin endpoints under `app/api`. PostgreSQL behind `pg` stores the existing `pharmacy` data model. Staff credentials and session cookies stay on the server. The project is deployed separately from the original template.

## Stock movements

No route writes `medicines.qty` directly. `lib/inventory.ts` locks the affected rows with `SELECT ... FOR UPDATE`, checks the quantities, updates them and writes one movement per medicine inside the caller's transaction, so any failure rolls back the stock change, the movement and the invoice together.

| Movement type | Written by |
| --- | --- |
| `OPENING_BALANCE` | a new medicine's opening quantity, the migration baseline and the seed |
| `POS_SALE` | `POST /api/admin/sales` |
| `PURCHASE_RECEIVED` | `POST /api/admin/purchases` with `receive: true`, or `PATCH /api/admin/purchases?id=` |
| `ONLINE_ORDER_ACCEPTED` | accepting an order (`new` to `preparing`) |
| `ONLINE_ORDER_CANCELLED` | cancelling an order whose stock was moved |
| `MANUAL_ADJUSTMENT` | `POST /api/admin/inventory/adjustments`, or a quantity change through `PATCH /api/admin/medicines` with a reason |
| `CUSTOMER_RETURN`, `SUPPLIER_RETURN`, `STOCK_CORRECTION` | reserved for the flows in [docs/roadmap.md](docs/roadmap.md) |

Changes are signed: positive adds stock, negative removes it. Check constraints enforce `qty_after = qty_before + qty_change` and that neither side is negative. A partial unique index on `(movement_type, reference_type, reference_id, medicine_id)` stops a retried operation from posting twice. History stores the medicine id and the reference as plain values, so deleting an invoice, an order or a staff member never deletes a movement.

Endpoints:

- `GET /api/admin/inventory/movements`: any signed-in staff member. `page`, `pageSize` (max 100), `medicineId`, `type` (repeatable or comma separated), `from`, `to` (Cairo dates), `referenceType`, `referenceId`. Returns medicine name, movement type, change, before and after, reason, reference, staff name and time. Unknown parameters are rejected.
- `POST /api/admin/inventory/adjustments`: needs `medicine.update`. Body `{ medicineId, newQty, reason }` sets the counted quantity and records the difference. The reason is required.

### Migrating an existing database

`db/schema.sql` builds a new database. An existing one needs the versioned migration:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0001_stock_movements.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0002_medicine_batches.sql
```

It only adds: the table, its indexes and constraints, and `received_at` and `received_by` on `purchases`. It never changes a quantity, deletes a row or rewrites history, and it can be re-run. The stock that already exists has no real history behind it, so the migration writes one `OPENING_BALANCE` movement per medicine (`0` to the current quantity, reference `migration/0001`) instead of inventing movements. Orders accepted before this feature are not backfilled: cancelling one restores its order lines and records that restoration.

## Batches and expiry

Stock lives in `pharmacy.medicine_batches`: one row per medicine, batch number, expiry date, supplier, purchase, manufacturing date, original quantity, remaining quantity, unit cost and status (`Active`, `Depleted`, `Withdrawn`). `medicines.qty` is a cache of the sum of a medicine's batches, rewritten by the inventory service in the same transaction, so a query that reads it still agrees with the ledger.

`lib/batches.ts` owns the batch operations: create, receive, FEFO allocation, restore to the original batch, sellable and physical quantities, batch listing, and the expiry summary. Everything runs inside the caller's transaction with `SELECT ... FOR UPDATE` on the batches it touches.

### FEFO

A sale takes stock from the earliest expiring batch first:

1. Eligible batches are `Active`, have stock, and have an expiry date that is empty or today/later in the pharmacy's timezone (`Africa/Cairo`).
2. They are ordered by expiry date, undated stock last, then by age.
3. The requested quantity is taken batch by batch, so one line can consume several batches.
4. Each consumed batch gets its own movement with the batch id and the invoice or order reference.
5. Expired stock is never allocated. If the eligible stock cannot cover the request, the whole operation fails with `insufficient_stock` and nothing is deducted.

Example: 10 units expiring in March, 25 in June and 40 in December, selling 18, leaves 0, 17 and 40.

### Purchases

Each purchase line carries a batch number, an expiry date, an optional manufacturing date and the real unit cost paid for that lot; the medicine's default buy price is only a fallback. A purchase saved as pending changes no stock. Receiving it locks the purchase and the affected batches, creates or tops up each batch (a batch number that already exists for the medicine is only topped up when its expiry matches), records the movements, updates the supplier balance and marks the purchase received, once.

### Manual adjustments and write-offs

`POST /api/admin/inventory/adjustments` with a `batchId` sets that batch's counted quantity. Without one it sets the medicine total: an increase creates an adjustment batch, a decrease writes off the earliest expiring batches first. A reason is always required. `POST /api/admin/batches/{id}/write-off` removes damaged or expired stock from one batch, records the responsible employee, and keeps the batch and its history.

### Expiry

The admin's الصلاحية view groups batches into expired, 30, 60 and 90 day windows and shows the value at risk as remaining quantity times batch cost. Expiry is calculated from the date every time it is read, never stored, so a batch becomes unsellable without a job running.

Endpoints:

- `GET /api/admin/batches` with `search` (medicine or batch number), `medicineId`, `supplierId`, `expiry` (`expired`, `d30`, `d60`, `d90`, `valid`, `unknown`), `status`, `sort` (`expiry`, `medicine`, `recent`), `page`, `pageSize`.
- `POST /api/admin/batches` creates a batch with an opening quantity; needs `batch.create`.
- `GET /api/admin/batches/{id}` returns the batch and its movements.
- `POST /api/admin/batches/{id}/write-off` removes quantity with a reason; needs `stock.writeoff`.
- `GET /api/admin/batches/summary` returns the expiry counts, units and values.
- `GET /api/admin/inventory/movements` accepts `batchId` and returns the batch number.

Permissions: `batch.create`, `batch.update` and `stock.writeoff` belong to Pharmacist and Inventory (Owner has everything); a Cashier can sell but cannot create batches, adjust stock or write anything off. The API enforces this, not the UI.

### Migrating an existing database with stock

The migration gives every medicine one `OPENING` batch holding the quantity, cost and expiry it already had, and writes no movement, because the Phase 1 opening balances already describe that stock. A medicine with no expiry gets an undated batch: it stays sellable, and the expiry screens show it as "غير محدد". Total stock is identical before and after.

## Local development

Use Node.js 22 and a local PostgreSQL database. Run `npm ci`, copy `.env.example` to `.env.local`, and set `DATABASE_URL` to a new empty local database. Then:

```sh
set -a; . ./.env.local; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql -f db/seed.sql
```

To try `/admin`, set a new local-only `DEMO_STAFF_PASSWORD` in your shell and run `node db/create-demo-staff.mjs`. Sign in as `local-demo@example.test` with that password. The helper won't run against a remote database. The seed is synthetic; do not run it against the live demo.

```sh
npm run dev       # http://localhost:3000
npm run typecheck
npm test
npm run test:integration   # temporary, embedded PostgreSQL with synthetic fixtures
npm run build
```

The unit tests cover delivery minimums, stock shortages, invalid status transitions and idempotent acceptance, phone masking, the inventory rules (quantity validation, required reasons, merged movement lines, query filters), and the batch rules (FEFO order, expired and depleted exclusion, expiry windows, the Cairo date, batch validation). The integration suite starts a temporary embedded PostgreSQL and the real app, then exercises the route handlers: POS sales and their movements, credit invoices, refused negative stock, manual adjustments, pending and received purchases, duplicate receiving, order acceptance and cancellation, a legacy order without movements, a forced movement failure that must roll back the whole sale, role checks, movement filters and pagination, and a final check that every medicine quantity equals the sum of its movements. A third suite covers batches: creation and validation, duplicate numbers, FEFO across several batches, expired stock being unsellable, refused sales leaving stock untouched, two batches in one purchase, receiving once, order acceptance and cancellation returning to the same batch, expiry filters and summary, write-offs, and role checks.

## Screenshots

| Storefront | Orders queue |
| --- | --- |
| ![Arabic storefront](docs/screenshots/storefront.png) | ![Staff order queue](docs/screenshots/orders.png) |
