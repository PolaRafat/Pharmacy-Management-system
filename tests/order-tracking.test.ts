import assert from 'node:assert/strict';
import test from 'node:test';
import { canCancel, canReschedule, etaAt, slotOptions, timeline } from '../lib/order-tracking.ts';

const rules = { fee: 25, freeOver: 500, minOrder: 150, minutes: 45 };
const order = { status: 'new', created_at: '2026-12-20T10:00:00.000Z', delivery_slot: null, stock_moved: false };

test('the timeline marks the current step and leaves the rest pending', () => {
  assert.deepEqual(timeline({ ...order, status: 'new' }).map((s) => s.state), ['current', 'pending', 'pending', 'pending']);
  assert.deepEqual(timeline({ ...order, status: 'out' }).map((s) => s.state), ['done', 'done', 'current', 'pending']);
  assert.deepEqual(timeline({ ...order, status: 'delivered' }).map((s) => s.state), ['done', 'done', 'done', 'current']);
});

test('a cancelled order keeps only the first step marked and has no arrival time', () => {
  assert.deepEqual(timeline({ ...order, status: 'cancelled' }).map((s) => s.state), ['done', 'pending', 'pending', 'pending']);
  assert.equal(etaAt({ ...order, status: 'cancelled' }, rules), null);
  assert.equal(etaAt({ ...order, status: 'delivered' }, rules), null);
});

test('the arrival time is the standard window unless the customer picked a slot', () => {
  const eta = etaAt(order, rules);
  assert.equal(eta?.toISOString(), '2026-12-20T10:45:00.000Z');
  const withSlot = etaAt({ ...order, delivery_slot: '2026-12-20T16:00:00.000Z' }, rules);
  assert.equal(withSlot?.toISOString(), '2026-12-20T16:00:00.000Z');
});

test('cancelling is allowed only until the pharmacy accepts the order', () => {
  assert.equal(canCancel(order), true);
  assert.equal(canCancel({ ...order, status: 'new', stock_moved: true }), false);
  assert.equal(canCancel({ ...order, status: 'preparing', stock_moved: true }), false);
  assert.equal(canCancel({ ...order, status: 'out' }), false);
});

test('rescheduling stops once the order is out, or the slot is less than half an hour away', () => {
  const now = new Date('2026-12-20T10:00:00.000Z');
  assert.equal(canReschedule(order, now), true);
  assert.equal(canReschedule({ ...order, status: 'preparing' }, now), true);
  assert.equal(canReschedule({ ...order, status: 'out' }, now), false);
  assert.equal(canReschedule({ ...order, status: 'delivered' }, now), false);
  assert.equal(canReschedule({ ...order, delivery_slot: '2026-12-20T10:20:00.000Z' }, now), false);
  assert.equal(canReschedule({ ...order, delivery_slot: '2026-12-20T11:30:00.000Z' }, now), true);
});

test('the offered slots start at least ninety minutes out and step by the hour', () => {
  const now = new Date('2026-12-20T10:00:00.000Z');
  const slots = slotOptions(now, 4);
  assert.equal(slots.length, 4);
  const first = new Date(slots[0]!.value).getTime();
  assert.ok(first >= now.getTime() + 90 * 60_000);
  assert.equal(new Date(slots[1]!.value).getTime() - first, 60 * 60_000);
  assert.equal(new Date(slots[0]!.value).getUTCMinutes(), 0);
  for (const slot of slots) assert.ok(slot.label.length > 0);
});
