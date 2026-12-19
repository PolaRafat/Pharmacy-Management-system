# Database migrations

`db/schema.sql` builds a brand new database. A database that already holds pharmacy data is upgraded with the numbered files here, in order, before the matching code is deployed.

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/0001_stock_movements.sql
```

Each migration is written to be safe on a live database and safe to re-run: it adds tables, columns, indexes and constraints, never drops anything, and never rewrites existing rows. Anything it needs to invent for the ledger is clearly labelled, such as the `OPENING_BALANCE` rows that start the stock history from the quantities that already exist.

| File | What it does |
| --- | --- |
| `0001_stock_movements.sql` | Creates `pharmacy.stock_movements` with its indexes and constraints, adds `received_at` and `received_by` to `pharmacy.purchases`, and writes one `OPENING_BALANCE` movement per medicine with stock. |

To verify after running:

```sql
select count(*) from pharmacy.stock_movements;                          -- one opening row per medicine with stock
select id, qty from pharmacy.medicines m
 where m.qty <> coalesce((select sum(qty_change) from pharmacy.stock_movements s where s.medicine_id = m.id), 0);
                                                                        -- must return no rows
```

The second query is the ledger invariant: for every medicine, the sum of its movements equals its quantity. If it returns rows after a migration, stop and inspect before deploying.
