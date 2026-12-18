# Pharmacy Management | Next.js

**بالعربي:** نموذج صيدلية بواجهة متجر عربية ولوحة إدارة. تقدر تجرب السلة والطلب، وتشوف المخزون بيتغيّر لما الطلب يتقبل. البيانات والطلبات والمدفوعات كلها تجريبية.

[Storefront](https://pharmacy-next-ashy.vercel.app/) · [Staff sign-in](https://pharmacy-next-ashy.vercel.app/admin)

## What works

- Arabic right-to-left catalogue with search, category filters, stock badges and a cart.
- Phone/password account, checkout, and order history. No payment or delivery is made. The demo stores a masked phone and a lookup hash, a placeholder instead of an address, and no visitor-supplied name or notes. Do not use real details in the demo.
- Staff sign-in, role checks, order queue, inventory records, POS invoices, customers, suppliers, sales history and reports. Staff and settings lists are read-only; owners can change their own sign-in details. A supplier purchase can be saved as pending or received into stock. The shared staff demo account cannot change its password or the inventory prices. The legacy admin's bilingual interface and richer charts are not part of this version.
- Accepting an order locks the order and affected inventory rows inside a transaction. Repeating the same status does not move stock again. Cancelling an accepted order returns its quantities. POS sales also lock and check inventory before recording an invoice.

## Structure

Next.js App Router, React, strict TypeScript and Tailwind CSS. Server Components load the catalogue and staff views. Interactive client components call same-origin endpoints under `app/api`. PostgreSQL behind `pg` stores the existing `pharmacy` data model. Staff credentials and session cookies stay on the server. The project is deployed separately from the original template.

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

The order tests cover minimums, delivery thresholds, stock shortages, invalid status transitions and idempotent acceptance. The phone test verifies compatibility with the original canonical form and checks that a number stays masked. The isolated integration tests exercise real route handlers for POS, inventory edits, supplier receiving and owner credential changes.

## Screenshots

| Storefront | Orders queue |
| --- | --- |
| ![Arabic storefront](docs/screenshots/storefront.png) | ![Staff order queue](docs/screenshots/orders.png) |
