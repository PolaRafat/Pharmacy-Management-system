# Care Pharmacy | Next.js pharmacy storefront and back office

**بالعربي:** Care Pharmacy، نموذج صيدلية بواجهة متجر عربية ولوحة إدارة. تقدر تجرب السلة والطلب، وتشوف المخزون بيتغيّر لما الطلب يتقبل. البيانات والطلبات والمدفوعات كلها تجريبية.

[Storefront](https://pharmacy-next-ashy.vercel.app/) · [Staff sign-in](https://pharmacy-next-ashy.vercel.app/admin)

To look around the admin, press **دخول كمراجع (قراءة فقط)** on the sign-in screen, or use `reviewer@pharmacy.example` / `Review-Only-2026`. It is a real `Viewer` role: every screen opens, every write is refused with 403, and it cannot change its own password.

## What works

- Arabic right-to-left catalogue with search, category filters, stock badges and a cart.
- Phone/password account, checkout, and order history. No payment or delivery is made. The demo stores a masked phone and a lookup hash, a placeholder instead of an address, and no visitor-supplied name or notes. Do not use real details in the demo.
- Staff sign-in, role checks, order queue, inventory records, POS invoices, customers, suppliers, sales history and reports. Staff and settings lists are read-only; owners can change their own sign-in details. A supplier purchase is saved as pending and received later, once, by whoever takes delivery. A credit sale is stored as unpaid, never as paid. The shared staff demo account cannot change its password or the inventory prices. The legacy admin's bilingual interface and richer charts are not part of this version.
- Stock is tracked per batch with an expiry date, and sold first-expired-first-out. A medicine's quantity is the sum of its batches, so the storefront, the POS and the reports all agree with the ledger.
- Every stock change goes through one transactional inventory service and leaves a movement behind: POS sales, purchase receiving, order acceptance and cancellation, and manual counts. Each row keeps the quantity before and after, the reference, the staff member and the time. Stock cannot go negative, and the same sale, receipt or cancellation cannot be posted twice. The inventory view lists the history with filters and has an adjustment form that requires a reason.
- Accepting an order locks the order and the affected inventory rows inside a transaction. Repeating the same status does not move stock again. Cancelling an accepted order returns exactly the quantities it took. POS sales lock and check inventory before recording an invoice.
- A customer can send their order to the pharmacy on WhatsApp, and the order is recorded before the message opens. The cart button re-prices the lines server-side, inserts the order with status `whatsapp` (its own queue in the admin, labelled "طلب واتساب", accepted like a new order so stock moves FEFO only when a pharmacist accepts it), and puts the order number on the first line of the message ("طلب رقم ORD-1021"). A guest is allowed: `orders.customer_id` is nullable and the name and phone are copied from the account only when someone is signed in. A client reference kept in the browser plus a unique index on `orders.client_ref` stops a double click from creating two orders. The number in `lib/whatsapp.ts` is a clearly labelled demo number (`0100 000 0000`); replace `WHATSAPP_NUMBER` and `WHATSAPP_DISPLAY` with the pharmacy's own line and set `WHATSAPP_IS_DEMO` to false before real use.
- A customer can track an order: `/account` lists their orders and each one opens a detail page with a four-step timeline (وصلنا الطلب، بيتجهز، مع المندوب، اتسلّم), the expected delivery time, and the option to move the delivery time or cancel while the order is still new. Both actions are real: they update the order row in one transaction, write an activity line the admin sees, and cancelling is refused once the pharmacy has accepted the order (that is when stock moves). The page also has a printable receipt (`/account/orders/<no>/receipt`) with a plain-text download, and "اطلب نفس الطلب تاني" refills the cart from that order. `delivery_slot` on `pharmacy.orders` is migration 0007; an order without one falls back to the standard delivery window.
- Product ratings are not shown: the demo catalogue has no reviews behind them, so the storefront shows no star rating and no review count anywhere rather than a number a visitor cannot check. The `rating` column stays in the database unused.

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

## Returns, refunds and supplier money

A sale can come back in part or in full, the money that goes back is tracked separately from the return, and the supplier side has a real ledger.

### Sales returns

`POST /api/admin/returns` takes an invoice, a reason and one or more lines. Every line is checked against what is still returnable on that invoice, valued at its share of what the customer actually paid (so an invoice-level discount and VAT come back in proportion), and tied to the batch the sale took it from, in the same earliest-expiry-first order the sale used.

Each returned quantity gets a disposition:

| Disposition | Stock effect |
| --- | --- |
| `resellable` | Goes back into the batch it came from, with a `CUSTOMER_RETURN` movement. Downgraded to `expired` when that batch has expired or was withdrawn since the sale. |
| `damaged` | Recorded, never back on the shelf. |
| `expired` | Recorded, never back on the shelf. |
| `quarantined` | Held. `POST /api/admin/returns/{id}/quarantine` decides `restocked` or `destroyed`, once. |

A sale made before batches existed returns into that medicine's `OPENING` batch.

### Refunds

A refund is its own record (`pharmacy.refunds`), never an edit of the invoice. It starts `Pending` and only becomes `Completed` when an employee confirms the money actually went back (`POST /api/admin/refunds/{id}/complete`). `POST /api/admin/refunds/{id}/cancel` records `Cancelled` or `Failed`; neither counts as refunded money.

The amount is capped by both sides: what is left of the return, and what the customer actually paid. A credit invoice therefore refunds nothing in cash, it reduces what the customer owes.

### Invoice state

The stored `invoices.status` stays the settlement marker it always was. The current position is derived: `Fully Paid`, `Partially Paid`, `Unpaid`, `Partially Refunded`, `Fully Refunded`, from billed, paid and returned amounts. `outstanding = total - paid - returned`, floored at zero.

### Supplier ledger

`pharmacy.supplier_ledger_entries` is the single source of truth for what the pharmacy owes. Positive means owed to the supplier.

| Kind | Sign |
| --- | --- |
| `OPENING` | Carries the balance the supplier already had when the ledger was introduced. |
| `PURCHASE_RECEIVED` | Positive, the value of each delivery. |
| `SUPPLIER_PAYMENT` | Negative. |
| `PURCHASE_RETURN` | Negative, the credit the supplier gives back. |
| `ADJUSTMENT` | Either, for a correction that is explained in its note. |

`suppliers.balance` is updated in the same transaction as the entry, so the cached number and the ledger always agree; the reconciliation page reports any drift instead of repairing it.

### Supplier payments and purchase returns

`POST /api/admin/suppliers/{id}/payments` records cash, bank transfer, card or other, optionally against one purchase. A purchase-linked payment cannot exceed what that purchase still owes, and a repeated reference is refused. `POST /api/admin/purchase-returns` returns received stock to the supplier from the batch it arrived in, reduces the supplier balance by the value, and never touches the original purchase.

### Partial purchase receiving

A purchase can arrive in several deliveries. `POST /api/admin/purchases/{id}/receipts` records one delivery: quantities per line, each with its own batch number, expiry and unit cost, so one line can land in several batches. Only received quantities move stock, the purchase goes `Pending` → `Partially received` → `Received`, and a repeated delivery reference is refused.

### Permissions

| Action | Owner | Pharmacist | Cashier | Inventory |
| --- | --- | --- | --- | --- |
| `return.view`, `refund.view`, `supplier.view`, `purchase.view` | yes | yes | yes | yes |
| `return.create` | yes | yes | yes | no |
| `refund.create`, `refund.complete`, `supplier.payment.create` | yes | yes | no | no |
| `purchase.receive`, `purchase.return.create` | yes | yes | no | yes |

### Reconciliation

`/admin?view=reconcile` runs the checks the tests run: medicine stock against its batches and its movements, supplier balance against the ledger, invoice totals against their lines, refunds against returned value, received quantities against delivery records, and any batch with negative stock.

### Known limitations

- No card or wallet provider is connected. A refund is a manual record; the system never claims money moved on its own.
- Customer partial payments are not modelled: an invoice is either paid at the counter or on credit.
- Store credit is not implemented as a refund method.
- Quarantined stock is tracked per return allocation, not as a separate warehouse location.

### Tests

```sh
npm run typecheck
npm test                      # unit rules: money, allocation, invoice state, validation
npm run test:integration      # PGlite + the real route handlers
npm run build
```

## Reports, staff and the supplier review

### Reports

`/admin?view=reports` covers sales, profit and inventory for today, this week, this month or a custom range, daily or monthly, with a CSV export on each. The maths lives in `lib/reports-rules.ts` (pure, unit tested) and the queries in `lib/reports.ts`.

- Sales: revenue, invoice count, average, cash against credit, returns, refunds and net after returns, straight from the invoice rows.
- Profit: revenue, cost of goods sold and gross profit. Cost comes from the batch each sale actually consumed, joined through the stock movement's `batch_id`, and a batch cost is never edited after the fact, so it is the historical cost rather than today's buy price. A return reverses its own cost, whatever its disposition, so returned goods leave cost of goods sold and are never counted as a purchase. Sale lines whose batch has no recorded cost are listed by invoice number and reported as unknown rather than costed at zero.
- Inventory: units, active medicines, low stock, out of stock, near-expiry batches (90 days), expired batches and best sellers net of returns. Valuation is the remaining quantity of each batch times its recorded cost, with expired stock valued separately and never treated as sellable.

A credit invoice counts as a sale in revenue and is also reported on its own, so the cash figure is never inflated. Cancelled online orders never become invoices, so they cannot reach these numbers.

### Staff management

`/admin?view=staff` lists employees with the activity the existing audit data can attribute to them (invoices, stock movements, returns, deliveries, refunds), and lets an owner add an employee, edit their details, change their role, stop or start the account, and set a password.

Guards, all enforced in the route handlers and not by hiding buttons:

- `staff.manage` is Owner-only.
- Nobody can change their own role, and nobody can deactivate their own account.
- The last active owner cannot be demoted or deactivated.
- Passwords are hashed with the existing scrypt helper, never returned and never logged, and must be at least ten characters with letters and numbers.

### Supplier balance review

`/admin?view=supplier-review` is read-only. For each supplier it shows the stored balance, the opening ledger entry, received purchases, supplier payments, purchase returns, the balance calculated from those records, the difference and a status of Matched, Difference Found, Missing Historical Data or Needs Manual Review.

The calculation is opening + received − payments − returns, the same rule the ledger uses, so a difference means the stored balance and the ledger disagree rather than two formulas disagreeing. `purchases.paid` is legacy: it is shown for reference and never counted as a payment, because counting it alongside `supplier_payments` is exactly the double count to avoid. Purchases with no line items are reported as missing historical data instead of being valued from a total alone. The endpoint has no write handler, and nothing on the page can change a balance.

### Permissions added

`report.view` (reports and the supplier review) is Owner and Pharmacist only. `staff.manage` keeps its existing Owner-only meaning.

## Local development

Use Node.js 22 and a local PostgreSQL database. Run `npm ci`, copy `.env.example` to `.env.local`, and set `DATABASE_URL` to a new empty local database. Then:

```sh
set -a; . ./.env.local; set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/schema.sql -f db/seed.sql
```

`db/seed.sql` is the synthetic admin fixture. The shop itself is restored by `db/storefront_catalog.sql`: the 25 demo storefront products with their brand names, sizes, prices, ratings and packshot references, the 18 medicines behind them, and one opening batch and stock movement each, so a rebuilt database shows the same catalogue as the live demo.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/storefront_catalog.sql
```

Product photos ship in the repo at `public/photos/p1.jpg` … `p25.jpg`, so nothing is downloaded. The file is safe to re-run: it resets the catalogue's presentation fields and never touches stock that already exists.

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

Both were taken from the live deployment. The link preview image is `public/og.png` (1200x630), set through the Open Graph and Twitter tags in `app/layout.tsx`.
