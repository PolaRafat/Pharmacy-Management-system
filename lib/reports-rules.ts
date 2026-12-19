/** Pure reporting rules: date ranges, bucketing, averages and valuation maths.
 *  No database or framework imports, so the numbers can be unit tested on their own. */

export const RANGES = ['today', 'week', 'month', 'custom'] as const;
export type RangeKind = (typeof RANGES)[number];

export const GROUPS = ['day', 'month'] as const;
export type GroupKind = (typeof GROUPS)[number];

export interface Range {
  from: string;
  to: string;
  label: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function shiftDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Monday of the week that holds the given day. */
export function weekStart(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = (date.getUTCDay() + 6) % 7;
  return shiftDays(day, -weekday);
}

/** First day of the month that holds the given day. */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/**
 * Turns a range choice into the dates the reports query. `today` is the Cairo date,
 * so a report never straddles midnight in another timezone.
 */
export function resolveRange(kind: RangeKind, today: string, from?: string | null, to?: string | null): Range {
  if (!isIsoDate(today)) throw new Error('today must be a calendar date');
  switch (kind) {
    case 'today':
      return { from: today, to: today, label: 'اليوم' };
    case 'week':
      return { from: weekStart(today), to: today, label: 'هذا الأسبوع' };
    case 'month':
      return { from: monthStart(today), to: today, label: 'هذا الشهر' };
    case 'custom': {
      const start = from && isIsoDate(from) ? from : monthStart(today);
      const end = to && isIsoDate(to) ? to : today;
      if (start > end) throw new Error('the start date is after the end date');
      return { from: start, to: end, label: `${start} → ${end}` };
    }
    default:
      throw new Error('unknown range');
  }
}

/** The bucket a group-by uses; a range longer than 62 days reads better by month. */
export function resolveGroup(group: GroupKind | undefined, range: Range): GroupKind {
  if (group) return group;
  const days = (new Date(`${range.to}T00:00:00Z`).getTime() - new Date(`${range.from}T00:00:00Z`).getTime()) / 86_400_000;
  return days > 62 ? 'month' : 'day';
}

export const round2 = (value: number): number => Math.round(value * 100) / 100;

export interface SalesTotals {
  revenue: number;
  count: number;
  cash: number;
  credit: number;
  returned: number;
  refunded: number;
  net: number;
  average: number;
}

/**
 * Sales totals from the stored invoice rows. A credit sale is a sale, so it counts in
 * revenue, and it is also reported separately so the cash figure is never inflated.
 */
export function salesTotals(input: {
  invoices: { total: number; payment: string }[];
  returned: number;
  refunded: number;
}): SalesTotals {
  const revenue = round2(input.invoices.reduce((sum, invoice) => sum + invoice.total, 0));
  const count = input.invoices.length;
  const cash = round2(input.invoices.filter((invoice) => invoice.payment !== 'Credit').reduce((sum, invoice) => sum + invoice.total, 0));
  const credit = round2(revenue - cash);
  const returned = round2(input.returned);
  const refunded = round2(input.refunded);
  return {
    revenue,
    count,
    cash,
    credit,
    returned,
    refunded,
    net: round2(revenue - returned),
    average: count ? round2(revenue / count) : 0,
  };
}

export interface ProfitTotals {
  revenue: number;
  cost: number;
  profit: number;
  margin: number;
  unknownCost: number;
}

/**
 * Revenue, cost of goods sold and gross profit. `unknownCost` counts the sale lines
 * whose batch cost could not be established; those are reported, never costed at zero.
 */
export function profitTotals(input: { revenue: number; cost: number; unknownCost: number }): ProfitTotals {
  const revenue = round2(input.revenue);
  const cost = round2(input.cost);
  const profit = round2(revenue - cost);
  return {
    revenue,
    cost,
    profit,
    margin: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0,
    unknownCost: input.unknownCost,
  };
}

export interface BatchValue {
  availableQuantity: number;
  unitCost: number;
  expired: boolean;
  costKnown: boolean;
}

export interface Valuation {
  sellable: number;
  expired: number;
  units: number;
  expiredUnits: number;
  unknownCostBatches: number;
}

/**
 * Inventory value from the batches that are actually on the shelf. Expired stock is
 * valued separately and never counted as sellable, and a batch without a cost is
 * counted rather than valued at zero.
 */
export function inventoryValuation(batches: BatchValue[]): Valuation {
  let sellable = 0;
  let expired = 0;
  let units = 0;
  let expiredUnits = 0;
  let unknownCostBatches = 0;
  for (const batch of batches) {
    if (batch.availableQuantity <= 0) continue;
    if (!batch.costKnown) unknownCostBatches += 1;
    const value = round2(batch.availableQuantity * batch.unitCost);
    if (batch.expired) {
      expired = round2(expired + value);
      expiredUnits += batch.availableQuantity;
    } else {
      sellable = round2(sellable + value);
      units += batch.availableQuantity;
    }
  }
  return { sellable, expired, units, expiredUnits, unknownCostBatches };
}

/** A short, human label for the profit state of one report row. */
export function profitLabel(profit: ProfitTotals): string {
  if (profit.unknownCost > 0 && profit.revenue === 0) return 'تكلفة غير معروفة';
  if (profit.profit < 0) return 'خسارة';
  return `${profit.margin}%`;
}
