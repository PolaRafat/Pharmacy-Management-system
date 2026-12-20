import type { DeliveryRules } from '@/lib/types';

export type TrackStatus = 'new' | 'preparing' | 'out' | 'delivered' | 'cancelled';

export interface TrackOrder {
  status: TrackStatus | string;
  created_at: string;
  delivery_slot?: string | null;
  stock_moved?: boolean;
}

export interface TrackStep { key: string; label: string; state: 'done' | 'current' | 'pending' }

const STEPS = [
  { key: 'new', label: 'وصلنا الطلب' },
  { key: 'preparing', label: 'بيتجهز' },
  { key: 'out', label: 'مع المندوب' },
  { key: 'delivered', label: 'اتسلّم' },
] as const;

export const TRACK_STEP_LABELS = STEPS.map((step) => step.label);

/** The four-step timeline, with the current step marked and later steps pending. */
export function timeline(order: TrackOrder): TrackStep[] {
  if (order.status === 'cancelled') {
    return STEPS.map((step, index) => ({ key: step.key, label: step.label, state: index === 0 ? 'done' : 'pending' }));
  }
  const at = STEPS.findIndex((step) => step.key === order.status);
  return STEPS.map((step, index) => ({
    key: step.key,
    label: step.label,
    state: at < 0 ? 'pending' : index < at ? 'done' : index === at ? 'current' : 'pending',
  }));
}

/** Where the order should be, as an instant: the slot the customer picked, else the standard window. */
export function etaAt(order: TrackOrder, rules: DeliveryRules): Date | null {
  if (order.status === 'delivered' || order.status === 'cancelled') return null;
  if (order.delivery_slot) {
    const slot = new Date(order.delivery_slot);
    if (!Number.isNaN(slot.getTime())) return slot;
  }
  const created = new Date(order.created_at);
  if (Number.isNaN(created.getTime())) return null;
  return new Date(created.getTime() + rules.minutes * 60_000);
}

/** A customer can cancel until the pharmacy accepts the order; after that they call the branch. */
export function canCancel(order: TrackOrder): boolean {
  return order.status === 'new' && !order.stock_moved;
}

/** Rescheduling stays open until the order is out for delivery and the slot is still ahead. */
export function canReschedule(order: TrackOrder, now: Date = new Date()): boolean {
  if (order.status !== 'new' && order.status !== 'preparing') return false;
  const slot = order.delivery_slot ? new Date(order.delivery_slot) : null;
  if (!slot || Number.isNaN(slot.getTime())) return true;
  return slot.getTime() > now.getTime() + 30 * 60_000;
}

/** Hourly slots from tomorrow's hours, with a 90-minute lead so the pharmacy can prepare. */
export function slotOptions(now: Date = new Date(), count = 12): { value: string; label: string }[] {
  const start = new Date(now.getTime() + 90 * 60_000);
  start.setMinutes(0, 0, 0);
  if (start.getMinutes() > 0) start.setMinutes(0, 0, 0);
  const first = new Date(start.getTime() + 60 * 60_000);
  const options: { value: string; label: string }[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = new Date(first.getTime() + index * 60 * 60_000);
    options.push({ value: at.toISOString(), label: cairoLabel(at) });
  }
  return options;
}

const label = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', ...options }).format;

/** Cairo wall-clock text, so the slot reads the same for a customer anywhere. */
export function cairoLabel(at: Date): string {
  return label({ weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })(at);
}

export function cairoTime(at: Date): string {
  return label({ hour: 'numeric', minute: '2-digit' })(at);
}

export function cairoDay(at: Date): string {
  return label({ weekday: 'long', day: 'numeric', month: 'long' })(at);
}
