'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { money } from '@/components/storefront/ProductCard';
import { useCart } from '@/components/storefront/cart-store';
import { canCancel, canReschedule, cairoLabel, etaAt, slotOptions, timeline } from '@/lib/order-tracking';
import type { DeliveryRules } from '@/lib/types';

interface TrackOrder {
  no: string;
  status: string;
  stock_moved: boolean;
  created_at: string;
  delivery_slot: string | null;
  subtotal: number;
  delivery_fee: number;
  total: number;
  payment: string;
}

interface TrackItem { product_id?: string | null; name: string; price: number; qty: number; line_total: number }

const STATUS_AR: Record<string, string> = { whatsapp: 'طلب واتساب', new: 'جديد', preparing: 'بيتجهز', out: 'مع المندوب', delivered: 'اتسلّم', cancelled: 'اتلغى' };

export function OrderTracking({ order: initial, items, rules }: { order: TrackOrder; items: TrackItem[]; rules: DeliveryRules }) {
  const [order, setOrder] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [slot, setSlot] = useState('');
  const router = useRouter();
  const { addMany } = useCart();

  const steps = useMemo(() => timeline(order), [order]);
  const eta = useMemo(() => etaAt(order, rules), [order, rules]);
  const slots = useMemo(() => slotOptions(new Date()), []);
  const cancellable = canCancel(order);
  const reschedulable = canReschedule(order);

  const post = async (payload: Record<string, unknown>) => {
    setBusy(true); setError(''); setNote('');
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.no)}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      });
      const data: { order?: TrackOrder; error?: string } = await response.json();
      if (!response.ok || !data.order) {
        setError(data.error === 'cancel_not_allowed' ? 'الصيدلية استلمت الطلب خلاص، فمينفعش يتلغى من الموقع. اتصل بالفرع.'
          : data.error === 'reschedule_not_allowed' ? 'الطلب خرج للتوصيل، فمينفعش تغيّر الموعد دلوقتي.'
            : 'مش قادر أكمّل، جرّب تاني.');
        return;
      }
      setOrder((current) => ({ ...current, ...data.order }));
      setNote(payload.action === 'cancel' ? 'اتلغى الطلب.' : 'اتغيّر موعد التسليم.');
    } catch { setError('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  };

  const reorder = () => {
    const next: Record<string, number> = {};
    for (const item of items) if (item.product_id) next[item.product_id] = Math.min(99, (next[item.product_id] ?? 0) + item.qty);
    addMany(next);
    router.push('/cart');
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8">
      <div className="space-y-4">
        <section className="rounded-card border border-line bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold">حالة الطلب</p>
            <span className="rounded-full bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-800">{STATUS_AR[order.status] ?? order.status}</span>
          </div>
          {order.status === 'cancelled' ? (
            <p className="mt-3 rounded-control bg-danger-50 px-3 py-2 text-xs text-danger-700">الطلب ده اتلغى. لو محتاج حاجة تانية، اعمله من جديد.</p>
          ) : (
            <>
              <ol className="mt-4 space-y-3" data-testid="track-timeline">
                {steps.map((step, index) => (
                  <li key={step.key} className="flex items-start gap-3">
                    <span aria-hidden="true" className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${step.state === 'done' ? 'bg-brand-600 text-white' : step.state === 'current' ? 'border-2 border-brand-600 text-brand-700' : 'border border-line text-black/30'}`}>
                      {step.state === 'done' ? '✓' : index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className={`text-sm ${step.state === 'pending' ? 'text-black/40' : 'font-semibold'}`}>{step.label}</p>
                      {step.state === 'current' && eta ? <p className="text-[11px] text-black/50">التسليم المتوقع: {cairoLabel(eta)}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
              {order.delivery_slot ? (
                <p className="mt-3 rounded-control bg-black/[0.03] px-3 py-2 text-[11px] text-black/60">الموعد اللي انت اخترته: <strong>{cairoLabel(new Date(order.delivery_slot))}</strong></p>
              ) : null}
            </>
          )}
          {error ? <p className="mt-3 rounded-control bg-danger-50 px-3 py-2 text-xs text-danger-700">{error}</p> : null}
          {note ? <p className="mt-3 rounded-control bg-brand-50 px-3 py-2 text-xs text-brand-800">{note}</p> : null}
        </section>

        {order.status !== 'cancelled' && (cancellable || reschedulable) ? (
          <section className="rounded-card border border-line bg-white p-4 sm:p-5">
            <p className="text-sm font-bold">تعديل الطلب</p>
            {reschedulable ? (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="min-w-[200px] flex-1">
                  <span className="label">غيّر موعد التسليم</span>
                  <select className="input" value={slot} onChange={(event) => setSlot(event.target.value)} data-testid="slot-select">
                    <option value="">اختار موعد</option>
                    {slots.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <button type="button" className="btn-secondary btn-sm" disabled={busy || !slot} onClick={() => void post({ action: 'reschedule', slot })} data-testid="reschedule">
                  احفظ الموعد
                </button>
              </div>
            ) : null}
            {cancellable ? (
              <div className="mt-3 border-t border-line pt-3">
                <button type="button" className="text-xs font-semibold text-danger-700 underline" disabled={busy} onClick={() => void post({ action: 'cancel' })} data-testid="cancel-order">
                  الغي الطلب
                </button>
                <p className="mt-1 text-[11px] text-black/45">ينفع تلغي لحد ما الصيدلية تستلم الطلب. بعد كده اتصل بالفرع.</p>
              </div>
            ) : (
              <p className="mt-3 border-t border-line pt-3 text-[11px] text-black/45">الصيدلية استلمت الطلب، فالتعديل بقى بالتليفون مع الفرع.</p>
            )}
          </section>
        ) : null}

        <section className="rounded-card border border-line bg-white">
          <div className="border-b border-line px-4 py-3 text-sm font-bold">أصناف الطلب</div>
          <ul className="divide-y divide-line">
            {items.map((item, index) => (
              <li key={index} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 truncate">{item.name} <span className="text-black/45">× {item.qty}</span></span>
                <span className="num shrink-0">{money(item.line_total)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <aside className="rounded-card border border-line bg-white p-4 lg:sticky lg:top-24">
        <p className="text-sm font-bold">الفاتورة</p>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-black/55">المجموع</dt><dd className="num">{money(order.subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-black/55">التوصيل</dt><dd className="num">{order.delivery_fee === 0 ? 'مجاني' : money(order.delivery_fee)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>الإجمالي</dt><dd className="num">{money(order.total)}</dd></div>
        </dl>
        <Link href={`/account/orders/${order.no}/receipt`} className="btn-secondary mt-3 w-full text-center">الفاتورة</Link>
        <a href={`/api/orders/${order.no}/receipt`} className="mt-2 block text-center text-xs font-semibold text-brand-800 hover:underline">نزّل الفاتورة</a>
        <button type="button" className="btn-primary mt-3 w-full" onClick={reorder} data-testid="reorder">اطلب نفس الطلب تاني</button>
        <Link href="/account" className="mt-2 block text-center text-xs font-semibold text-brand-800 hover:underline">كل طلباتي</Link>
        <p className="mt-3 text-center text-[11px] text-black/40">طلب تجريبي: مفيش دفع حقيقي.</p>
      </aside>
    </div>
  );
}
