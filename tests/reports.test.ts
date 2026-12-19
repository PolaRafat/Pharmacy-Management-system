import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GROUPS,
  RANGES,
  inventoryValuation,
  isIsoDate,
  monthStart,
  profitLabel,
  profitTotals,
  resolveGroup,
  resolveRange,
  salesTotals,
  weekStart,
} from '../lib/reports-rules.ts';

test('the date ranges follow the Cairo calendar', () => {
  /* 2026-12-19 is a Saturday, so its week starts on Monday the 14th. */
  assert.equal(weekStart('2026-12-19'), '2026-12-14');
  assert.equal(weekStart('2026-12-14'), '2026-12-14');
  assert.equal(monthStart('2026-12-19'), '2026-12-01');
  assert.deepEqual(resolveRange('today', '2026-12-19'), { from: '2026-12-19', to: '2026-12-19', label: 'اليوم' });
  assert.deepEqual(resolveRange('week', '2026-12-19'), { from: '2026-12-14', to: '2026-12-19', label: 'هذا الأسبوع' });
  assert.deepEqual(resolveRange('month', '2026-12-19'), { from: '2026-12-01', to: '2026-12-19', label: 'هذا الشهر' });
});

test('a custom range is used as given and a backwards range is refused', () => {
  const range = resolveRange('custom', '2026-12-19', '2026-11-01', '2026-11-30');
  assert.equal(range.from, '2026-11-01');
  assert.equal(range.to, '2026-11-30');
  /* Missing bounds fall back to this month, never to an unbounded query. */
  const fallback = resolveRange('custom', '2026-12-19', null, null);
  assert.equal(fallback.from, '2026-12-01');
  assert.equal(fallback.to, '2026-12-19');
  assert.throws(() => resolveRange('custom', '2026-12-19', '2026-12-20', '2026-12-01'));
  assert.throws(() => resolveRange('today', '19/12/2026'));
});

test('a calendar date is validated, not just matched by shape', () => {
  assert.equal(isIsoDate('2026-12-19'), true);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('2026-13-01'), false);
  assert.equal(isIsoDate('19-12-2026'), false);
  assert.equal(isIsoDate('2026-1-1'), false);
  assert.equal(isIsoDate(20261219), false);
});

test('the bucket defaults to monthly for a range longer than two months', () => {
  assert.equal(resolveGroup(undefined, { from: '2026-12-01', to: '2026-12-19', label: '' }), 'day');
  assert.equal(resolveGroup(undefined, { from: '2026-01-01', to: '2026-12-19', label: '' }), 'month');
  assert.equal(resolveGroup('day', { from: '2026-01-01', to: '2026-12-19', label: '' }), 'day');
  assert.deepEqual([...RANGES], ['today', 'week', 'month', 'custom']);
  assert.deepEqual([...GROUPS], ['day', 'month']);
});

test('sales totals separate cash from credit and net off returns', () => {
  const totals = salesTotals({
    invoices: [
      { total: 239.4, payment: 'Cash' },
      { total: 100, payment: 'Card' },
      { total: 60, payment: 'Credit' },
    ],
    returned: 39.4,
    refunded: 20,
  });
  assert.equal(totals.revenue, 399.4);
  assert.equal(totals.count, 3);
  assert.equal(totals.cash, 339.4);
  assert.equal(totals.credit, 60);
  assert.equal(totals.returned, 39.4);
  assert.equal(totals.refunded, 20);
  assert.equal(totals.net, 360);
  assert.equal(totals.average, 133.13);
});

test('an empty day averages to zero rather than dividing by zero', () => {
  const totals = salesTotals({ invoices: [], returned: 0, refunded: 0 });
  assert.deepEqual(totals, { revenue: 0, count: 0, cash: 0, credit: 0, returned: 0, refunded: 0, net: 0, average: 0 });
});

test('profit is net revenue minus the cost of the batches that were sold', () => {
  const profit = profitTotals({ revenue: 360, cost: 210, unknownCost: 0 });
  assert.equal(profit.profit, 150);
  assert.equal(profit.margin, 41.7);
  /* A loss reports a negative profit and a negative margin, not a hidden zero. */
  const loss = profitTotals({ revenue: 100, cost: 130, unknownCost: 0 });
  assert.equal(loss.profit, -30);
  assert.equal(loss.margin, -30);
  /* The unknown count is carried alongside the profit, never folded into the cost. */
  const unknown = profitTotals({ revenue: 100, cost: 0, unknownCost: 2 });
  assert.equal(unknown.unknownCost, 2);
  assert.equal(unknown.profit, 100);
  assert.equal(profitLabel(unknown), '100%');
  assert.equal(profitLabel(loss), 'خسارة');
  assert.equal(profitLabel(profitTotals({ revenue: 0, cost: 0, unknownCost: 3 })), 'تكلفة غير معروفة');
});

test('inventory valuation keeps expired stock out of the sellable figure', () => {
  const valuation = inventoryValuation([
    { availableQuantity: 10, unitCost: 5, expired: false, costKnown: true },
    { availableQuantity: 4, unitCost: 5, expired: true, costKnown: true },
    { availableQuantity: 2, unitCost: 0, expired: false, costKnown: false },
    { availableQuantity: 0, unitCost: 99, expired: false, costKnown: true },
  ]);
  assert.equal(valuation.sellable, 50);
  assert.equal(valuation.expired, 20);
  assert.equal(valuation.units, 12);
  assert.equal(valuation.expiredUnits, 4);
  assert.equal(valuation.unknownCostBatches, 1);
});

test('an empty shelf values at zero', () => {
  assert.deepEqual(inventoryValuation([]), { sellable: 0, expired: 0, units: 0, expiredUnits: 0, unknownCostBatches: 0 });
});
