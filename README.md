# Pharmacy Management | Next.js

**بالعربي:** نموذج صيدلية بواجهة متجر عربية ولوحة إدارة. تقدر تجرب السلة والطلب، وتشوف المخزون بيتغيّر لما الطلب يتقبل. البيانات والطلبات والمدفوعات كلها تجريبية.

[Storefront](https://pharmacy-next-ashy.vercel.app/) · [Staff sign-in](https://pharmacy-next-ashy.vercel.app/admin)

## What works

- Arabic right-to-left catalogue with search, category filters, stock badges and a cart.
- Phone/password account, checkout, and order history. No payment or delivery is made. The demo stores a masked phone and a lookup hash, a placeholder instead of an address, and no visitor-supplied name or notes. Do not use real details in the demo.
- Staff sign-in, role checks, order queue, inventory records, POS invoices, customers, suppliers, sales history and reports. Staff and settings lists are read-only; owners can change their own sign-in details. A supplier purchase is saved as pending and received later, once, by whoever takes delivery. A credit sale is stored as unpaid, never as paid. The shared staff demo account cannot change its password or the inventory prices. The legacy admin's bilingual interface and richer charts are not part of this version.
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
```

It only adds: the table, its indexes and constraints, and `received_at` and `received_by` on `purchases`. It never changes a quantity, deletes a row or rewrites history, and it can be re-run. The stock that already exists has no real history behind it, so the migration writes one `OPENING_BALANCE` movement per medicine (`0` to the current quantity, reference `migration/0001`) instead of inventing movements. Orders accepted before this feature are not backfilled: cancelling one restores its order lines and records that restoration.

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

The unit tests cover delivery minimums, stock shortages, invalid status transitions and idempotent acceptance, phone masking, and the inventory rules (quantity validation, required reasons, merged movement lines, query filters). The integration suite starts a temporary embedded PostgreSQL and the real app, then exercises the route handlers: POS sales and their movements, credit invoices, refused negative stock, manual adjustments, pending and received purchases, duplicate receiving, order acceptance and cancellation, a legacy order without movements, a forced movement failure that must roll back the whole sale, role checks, movement filters and pagination, and a final check that every medicine quantity equals the sum of its movements.

## Screenshots

| Storefront | Orders queue |
| --- | --- |
| ![Arabic storefront](docs/screenshots/storefront.png) | ![Staff order queue](docs/screenshots/orders.png) |
