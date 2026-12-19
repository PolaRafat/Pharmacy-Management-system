import { query } from './db';
import { todayInCairo } from './inventory-rules';
import {
  inventoryValuation, profitTotals, resolveGroup, resolveRange, round2, salesTotals,
  type GroupKind, type Range, type RangeKind, type SalesTotals, type ProfitTotals, type Valuation,
} from './reports-rules';

const CAIRO_DATE = (column: string) => `(${column} at time zone 'Africa/Cairo')::date`;

export interface SalesRow {
  bucket: string;
  revenue: number;
  count: number;
  cash: number;
  credit: number;
  returned: number;
  refunded: number;
  net: number;
  average: number;
}

export interface SalesReport {
  range: Range;
  group: GroupKind;
  rows: SalesRow[];
  totals: SalesTotals;
}

/** Daily or monthly sales from the stored invoices, with returns and refunds netted off. */
export async function salesReport(range: Range, group: GroupKind): Promise<SalesReport> {
  const bucket = group === 'month' ? "date_trunc('month', d.day)::date::text" : 'd.day::text';
  const series = group === 'month'
    ? "select generate_series(date_trunc('month', $1::date), date_trunc('month', $2::date), interval '1 month')::date as day"
    : "select generate_series($1::date, $2::date, interval '1 day')::date as day";
  const rows = await query<{ bucket: string; revenue: number; count: number; cash: number; credit: number; returned: number; refunded: number }>(
    `with inv as (
       select ${CAIRO_DATE('created_at')} as day, total::float as total, payment
         from pharmacy.invoices
        where ${CAIRO_DATE('created_at')} between $1::date and $2::date
     ), ret as (
       select ${CAIRO_DATE('r.created_at')} as day, sum(i.line_total)::float as returned
         from pharmacy.sales_returns r join pharmacy.sales_return_items i on i.return_id = r.id
        where ${CAIRO_DATE('r.created_at')} between $1::date and $2::date
        group by 1
     ), ref as (
       select ${CAIRO_DATE('f.completed_at')} as day, sum(f.amount)::float as refunded
         from pharmacy.refunds f
        where f.status = 'Completed' and f.completed_at is not null
          and ${CAIRO_DATE('f.completed_at')} between $1::date and $2::date
        group by 1
     ), days as (
       ${series}
     )
     select ${bucket} as bucket,
            coalesce(sum(i.total), 0)::float as revenue,
            count(i.total)::int as count,
            coalesce(sum(i.total) filter (where i.payment <> 'Credit'), 0)::float as cash,
            coalesce(sum(i.total) filter (where i.payment = 'Credit'), 0)::float as credit,
            coalesce(max(r.returned), 0)::float as returned,
            coalesce(max(f.refunded), 0)::float as refunded
       from days d
       left join inv i on i.day = d.day
       left join ret r on r.day = d.day
       left join ref f on f.day = d.day
      group by 1 order by 1`,
    [range.from, range.to],
  );
  const totals = salesTotals({
    invoices: await query<{ total: number; payment: string }>(
      `select total::float as total, payment from pharmacy.invoices
        where ${CAIRO_DATE('created_at')} between $1::date and $2::date`,
      [range.from, range.to],
    ),
    returned: await scalar(
      `select coalesce(sum(i.line_total), 0)::float as n from pharmacy.sales_returns r
         join pharmacy.sales_return_items i on i.return_id = r.id
        where ${CAIRO_DATE('r.created_at')} between $1::date and $2::date`,
      [range.from, range.to],
    ),
    refunded: await scalar(
      `select coalesce(sum(amount), 0)::float as n from pharmacy.refunds
        where status = 'Completed' and completed_at is not null
          and ${CAIRO_DATE('completed_at')} between $1::date and $2::date`,
      [range.from, range.to],
    ),
  });
  return {
    range,
    group,
    rows: rows.map((row) => {
      const net = round2(row.revenue - row.returned);
      return {
        bucket: row.bucket,
        revenue: round2(row.revenue),
        count: row.count,
        cash: round2(row.cash),
        credit: round2(row.credit),
        returned: round2(row.returned),
        refunded: round2(row.refunded),
        net,
        average: row.count ? round2(row.revenue / row.count) : 0,
      };
    }),
    totals,
  };
}

export interface ProfitRow {
  bucket: string;
  revenue: number;
  returned: number;
  cost: number;
  profit: number;
  margin: number;
  unknownCost: number;
}

export interface ProfitReport {
  range: Range;
  group: GroupKind;
  rows: ProfitRow[];
  totals: ProfitTotals;
  netRevenue: number;
  unknownInvoices: { no: string; day: string }[];
}

/**
 * Profit from the batches each sale actually consumed. Batch costs are never edited
 * after the fact, so the cost used here is the historical one, not today's buy price.
 * A return reverses its own cost, whatever the disposition, so returned goods never
 * stay in cost of goods sold and are never treated as a purchase.
 */
export async function profitReport(range: Range, group: GroupKind): Promise<ProfitReport> {
  const bucket = group === 'month' ? "date_trunc('month', d.day)::date::text" : 'd.day::text';
  const rows = await query<{ bucket: string; revenue: number; returned: number; cost: number; unknown: number }>(
    `with sales as (
       select ${CAIRO_DATE('created_at')} as day, sum(total)::float as revenue
         from pharmacy.invoices
        where ${CAIRO_DATE('created_at')} between $1::date and $2::date
        group by 1
     ), ret as (
       select ${CAIRO_DATE('r.created_at')} as day, sum(i.line_total)::float as returned
         from pharmacy.sales_returns r join pharmacy.sales_return_items i on i.return_id = r.id
        where ${CAIRO_DATE('r.created_at')} between $1::date and $2::date
        group by 1
     ), sold_cost as (
       select ${CAIRO_DATE('m.created_at')} as day,
              sum(-m.qty_change * coalesce(b.unit_cost, 0))::float as cost,
              sum(-m.qty_change) filter (where coalesce(b.unit_cost, 0) = 0)::int as unknown
         from pharmacy.stock_movements m
         left join pharmacy.medicine_batches b on b.id = m.batch_id
        where m.movement_type = 'POS_SALE'
          and ${CAIRO_DATE('m.created_at')} between $1::date and $2::date
        group by 1
     ), back_cost as (
       select ${CAIRO_DATE('r.created_at')} as day,
              sum(a.qty * coalesce(b.unit_cost, 0))::float as cost
         from pharmacy.sales_returns r
         join pharmacy.sales_return_items i on i.return_id = r.id
         join pharmacy.sales_return_allocations a on a.return_item_id = i.id
         left join pharmacy.medicine_batches b on b.id = a.batch_id
        where ${CAIRO_DATE('r.created_at')} between $1::date and $2::date
        group by 1
     ), days as (
       select day from sales union select day from ret union select day from sold_cost union select day from back_cost
     )
     select ${bucket} as bucket,
            coalesce(max(s.revenue), 0)::float as revenue,
            coalesce(max(r.returned), 0)::float as returned,
            coalesce(max(c.cost), 0)::float - coalesce(max(k.cost), 0)::float as cost,
            coalesce(max(c.unknown), 0)::int as unknown
       from days d
       left join sales s on s.day = d.day
       left join ret r on r.day = d.day
       left join sold_cost c on c.day = d.day
       left join back_cost k on k.day = d.day
      group by 1 order by 1`,
    [range.from, range.to],
  );
  const [totalsRow] = await query<{ revenue: number; returned: number; cost: number; unknown: number }>(
    `select
       (select coalesce(sum(total), 0)::float from pharmacy.invoices
         where ${CAIRO_DATE('created_at')} between $1::date and $2::date) as revenue,
       (select coalesce(sum(i.line_total), 0)::float from pharmacy.sales_returns r
          join pharmacy.sales_return_items i on i.return_id = r.id
         where ${CAIRO_DATE('r.created_at')} between $1::date and $2::date) as returned,
       (select coalesce(sum(-m.qty_change * coalesce(b.unit_cost, 0)), 0)::float from pharmacy.stock_movements m
          left join pharmacy.medicine_batches b on b.id = m.batch_id
         where m.movement_type = 'POS_SALE' and ${CAIRO_DATE('m.created_at')} between $1::date and $2::date)
       - (select coalesce(sum(a.qty * coalesce(b.unit_cost, 0)), 0)::float from pharmacy.sales_returns r
            join pharmacy.sales_return_items i on i.return_id = r.id
            join pharmacy.sales_return_allocations a on a.return_item_id = i.id
            left join pharmacy.medicine_batches b on b.id = a.batch_id
           where ${CAIRO_DATE('r.created_at')} between $1::date and $2::date) as cost,
       (select count(*)::int from pharmacy.stock_movements m left join pharmacy.medicine_batches b on b.id = m.batch_id
         where m.movement_type = 'POS_SALE' and coalesce(b.unit_cost, 0) = 0
           and ${CAIRO_DATE('m.created_at')} between $1::date and $2::date) as unknown`,
    [range.from, range.to],
  );
  const revenue = totalsRow?.revenue ?? 0;
  const returned = totalsRow?.returned ?? 0;
  const netRevenue = round2(revenue - returned);
  const totals = profitTotals({ revenue: netRevenue, cost: totalsRow?.cost ?? 0, unknownCost: totalsRow?.unknown ?? 0 });
  const unknownInvoices = await query<{ no: string; day: string }>(
    `select distinct i.no, ${CAIRO_DATE('i.created_at')}::text as day
       from pharmacy.invoices i
       join pharmacy.stock_movements m on m.reference_type = 'invoice' and m.reference_id = i.id
       left join pharmacy.medicine_batches b on b.id = m.batch_id
      where m.movement_type = 'POS_SALE' and coalesce(b.unit_cost, 0) = 0
        and ${CAIRO_DATE('i.created_at')} between $1::date and $2::date
      order by day desc, i.no limit 50`,
    [range.from, range.to],
  );
  return {
    range,
    group,
    rows: rows.map((row) => {
      const net = round2(row.revenue - row.returned);
      const profit = profitTotals({ revenue: net, cost: row.cost, unknownCost: row.unknown });
      return {
        bucket: row.bucket, revenue: round2(row.revenue), returned: round2(row.returned),
        cost: round2(row.cost), profit: profit.profit, margin: profit.margin, unknownCost: row.unknown,
      };
    }),
    totals,
    netRevenue,
    unknownInvoices,
  };
}

export interface InventoryReport {
  valuation: Valuation;
  activeMedicines: number;
  lowStock: { id: string; name: string; qty: number; min: number }[];
  outOfStock: { id: string; name: string }[];
  nearExpiry: { batchNumber: string; name: string; quantity: number; expiryDate: string; daysLeft: number }[];
  expired: { batchNumber: string; name: string; quantity: number; expiryDate: string; daysLeft: number }[];
  bestSellers: { id: string; name: string; sold: number; returned: number; net: number; revenue: number }[];
  expiredUnits: number;
  totalUnits: number;
}

/** Inventory from the batches on the shelf, valued at the cost recorded on each batch. */
export async function inventoryReport(range: Range): Promise<InventoryReport> {
  const today = todayInCairo();
  const batches = await query<{ available_quantity: number; unit_cost: number; expired: boolean }>(
    `select available_quantity, unit_cost::float as unit_cost,
            (expiry_date is not null and expiry_date < $1::date) as expired
       from pharmacy.medicine_batches where available_quantity > 0`,
    [today],
  );
  const [counts] = await query<{ active: number; total_units: number }>(
    `select count(*)::int as active, coalesce(sum(qty), 0)::int as total_units from pharmacy.medicines where active`,
  );
  const [lowStock, outOfStock, nearExpiry, expired, bestSellers] = await Promise.all([
    query<{ id: string; name: string; qty: number; min: number }>(
      'select id, name, qty, min from pharmacy.medicines where active and qty <= min and qty > 0 order by qty, name limit 50'),
    query<{ id: string; name: string }>(
      'select id, name from pharmacy.medicines where active and qty = 0 order by name limit 50'),
    query<{ batch_number: string; name: string; quantity: number; expiry_date: string; days_left: number }>(
      `select b.batch_number, m.name, b.available_quantity as quantity, b.expiry_date::text as expiry_date,
              (b.expiry_date - $1::date)::int as days_left
         from pharmacy.medicine_batches b join pharmacy.medicines m on m.id = b.medicine_id
        where b.status = 'Active' and b.available_quantity > 0
          and b.expiry_date is not null and b.expiry_date >= $1::date and b.expiry_date <= $1::date + 90
        order by b.expiry_date, m.name limit 100`,
      [today]),
    query<{ batch_number: string; name: string; quantity: number; expiry_date: string; days_left: number }>(
      `select b.batch_number, m.name, b.available_quantity as quantity, b.expiry_date::text as expiry_date,
              (b.expiry_date - $1::date)::int as days_left
         from pharmacy.medicine_batches b join pharmacy.medicines m on m.id = b.medicine_id
        where b.available_quantity > 0 and b.expiry_date is not null and b.expiry_date < $1::date
        order by b.expiry_date, m.name limit 100`,
      [today]),
    query<{ id: string; name: string; sold: number; returned: number; revenue: number }>(
      `with sold as (
         select m.medicine_id, sum(-m.qty_change)::int as qty
           from pharmacy.stock_movements m
          where m.movement_type = 'POS_SALE' and ${CAIRO_DATE('m.created_at')} between $1::date and $2::date
          group by 1
       ), back as (
         select i.medicine_id, sum(i.qty)::int as qty, sum(i.line_total)::float as value
           from pharmacy.sales_returns r join pharmacy.sales_return_items i on i.return_id = r.id
          where ${CAIRO_DATE('r.created_at')} between $1::date and $2::date and i.medicine_id is not null
          group by 1
       ), revenue as (
         select it.medicine_id, sum(it.line_total)::float as value
           from pharmacy.invoice_items it join pharmacy.invoices i on i.id = it.invoice_id
          where ${CAIRO_DATE('i.created_at')} between $1::date and $2::date and it.medicine_id is not null
          group by 1
       )
       select med.id, med.name, coalesce(sold.qty, 0) as sold, coalesce(back.qty, 0) as returned,
              coalesce(revenue.value, 0) - coalesce(back.value, 0) as revenue
         from pharmacy.medicines med
         left join sold on sold.medicine_id = med.id
         left join back on back.medicine_id = med.id
         left join revenue on revenue.medicine_id = med.id
        where coalesce(sold.qty, 0) > 0
        order by (coalesce(sold.qty, 0) - coalesce(back.qty, 0)) desc, med.name limit 20`,
      [range.from, range.to]),
  ]);
  return {
    valuation: inventoryValuation(batches.map((batch) => ({
      availableQuantity: batch.available_quantity, unitCost: batch.unit_cost,
      expired: batch.expired, costKnown: batch.unit_cost > 0,
    }))),
    activeMedicines: counts?.active ?? 0,
    totalUnits: counts?.total_units ?? 0,
    lowStock, outOfStock,
    nearExpiry: nearExpiry.map((row) => ({
      batchNumber: row.batch_number, name: row.name, quantity: row.quantity,
      expiryDate: row.expiry_date, daysLeft: row.days_left,
    })),
    expired: expired.map((row) => ({
      batchNumber: row.batch_number, name: row.name, quantity: row.quantity,
      expiryDate: row.expiry_date, daysLeft: row.days_left,
    })),
    expiredUnits: expired.reduce((sum, row) => sum + row.quantity, 0),
    bestSellers: bestSellers.map((row) => ({
      id: row.id, name: row.name, sold: row.sold, returned: row.returned,
      net: row.sold - row.returned, revenue: round2(row.revenue),
    })),
  };
}

/** Resolves a request's range parameters once, so every report reads them the same way. */
export function parseReportQuery(params: URLSearchParams): { range: Range; group: GroupKind } {
  const kind = (['today', 'week', 'month', 'custom'] as const).find((value) => value === params.get('range')) ?? 'today';
  const group = (['day', 'month'] as const).find((value) => value === params.get('group'));
  const range = resolveRange(kind as RangeKind, todayInCairo(), params.get('from'), params.get('to'));
  return { range, group: resolveGroup(group, range) };
}

async function scalar(sql: string, args: unknown[]): Promise<number> {
  const [row] = await query<{ n: number }>(sql, args);
  return row?.n ?? 0;
}
