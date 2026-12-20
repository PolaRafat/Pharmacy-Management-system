'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { money } from '@/components/storefront/ProductCard';
import { useCart } from '@/components/storefront/cart-store';
import { WhatsAppOrderButton } from '@/components/storefront/WhatsAppOrderButton';
import { priceCart } from '@/lib/orders';
import { buildEnquiryMessage, buildOrderMessage } from '@/lib/whatsapp';
import type { DeliveryRules, Product } from '@/lib/types';

export function CartView({ products, rules }: { products: Product[]; rules: DeliveryRules }) {
  const { items, setQty, remove, count, ready } = useCart();
  const [me, setMe] = useState<{ name: string | null; phone: string | null } | null>(null);
  const [waOpen, setWaOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { customer: { name: string | null; phone: string | null } | null } | null) => { if (alive) setMe(d?.customer ?? null); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const lines = useMemo(() => Object.entries(items).map(([id, qty]) => ({ id, qty })), [items]);
  const totals = useMemo(() => priceCart(lines, products, rules), [lines, products, rules]);
  const waText = useMemo(() => buildOrderMessage({
    lines: totals.lines.map((line) => ({ name: line.product.name_ar, size: line.product.size, qty: line.qty, unitPrice: line.product.price, lineTotal: line.lineTotal })),
    subtotal: totals.subtotal,
    fee: totals.fee,
    total: totals.total,
    customer: me,
    payment: 'كاش عند الاستلام',
    minOrder: rules.minOrder,
  }), [totals, me, rules.minOrder]);

  if (!ready) return <p className="text-sm text-black/50">بيحمّل السلة…</p>;

  if (totals.lines.length === 0) {
    return (
      <div className="rounded-card border border-line bg-white p-10 text-center">
        <p className="text-sm font-semibold text-black/70">السلة فاضية</p>
        <p className="mt-1 text-xs text-black/50">اختار دوا من الكتالوج وابدأ الطلب.</p>
        <Link href="/shop" className="btn-primary mt-4 inline-flex">اتسوق دلوقتي</Link>
        <div className="mx-auto mt-4 max-w-xs">
          <WhatsAppOrderButton text={buildEnquiryMessage()} />
          <p className="mt-1 text-center text-[11px] text-black/40">عايز تسأل قبل ما تطلب؟ ابعتلنا على واتساب.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-8">
      <div className="rounded-card border border-line bg-white">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <p className="text-sm font-bold">الأصناف</p>
          <p className="text-xs text-black/50">{count} قطعة</p>
        </div>
        <ul className="divide-y divide-line">
          {totals.lines.map((line) => (
            <li key={line.product.id} className="flex gap-3 p-3 sm:p-4">
              <Link href={`/product/${line.product.id}`} className="relative size-20 shrink-0 overflow-hidden rounded-control border border-line bg-white sm:size-24">
                <Image src={`/photos/${line.product.id}.jpg`} alt={line.product.name_ar} fill sizes="96px" className="object-contain p-1" />
              </Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <Link href={`/product/${line.product.id}`} className="text-sm font-bold hover:text-brand-800">{line.product.name_ar}</Link>
                <p className="mt-0.5 text-[11px] text-black/50">{money(line.product.price)} للوحدة</p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex items-center rounded-control border border-line">
                    <button type="button" className="px-2.5 py-1 text-base leading-none text-black/60" onClick={() => setQty(line.product.id, line.qty - 1)} aria-label="أنقص">−</button>
                    <span className="num w-8 text-center text-sm font-semibold">{line.qty}</span>
                    <button type="button" className="px-2.5 py-1 text-base leading-none text-black/60" onClick={() => setQty(line.product.id, line.qty + 1)} aria-label="زيد">+</button>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="num text-sm font-bold">{money(line.lineTotal)}</span>
                    <button type="button" className="text-xs text-danger-700 underline" onClick={() => remove(line.product.id)}>شيل</button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <aside className="rounded-card border border-line bg-white p-4 lg:sticky lg:top-24">
        <p className="text-sm font-bold">ملخص الطلب</p>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-black/55">المجموع</dt><dd className="num">{money(totals.subtotal)}</dd></div>
          <div className="flex justify-between"><dt className="text-black/55">التوصيل</dt><dd className="num">{totals.fee === 0 ? 'مجاني' : money(totals.fee)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>الإجمالي</dt><dd className="num">{money(totals.total)}</dd></div>
        </dl>
        {totals.fee > 0 ? <p className="mt-2 text-[11px] text-black/45">التوصيل مجاني فوق {money(rules.freeOver)}.</p> : null}
        {totals.belowMin ? <p className="mt-3 rounded-control bg-warning-50 px-3 py-2 text-[11px] text-warning-800">الحد الأدنى للطلب {money(rules.minOrder)}.</p> : null}
        <Link
          href="/checkout"
          aria-disabled={totals.belowMin}
          className={`mt-4 flex w-full items-center justify-center rounded-control px-4 py-2.5 text-sm font-semibold ${totals.belowMin ? 'pointer-events-none bg-black/10 text-black/40' : 'bg-brand-600 text-white hover:bg-brand-700'}`}
        >
          كمّل الطلب
        </Link>
        <button
          type="button"
          onClick={() => setWaOpen((open) => !open)}
          data-testid="wa-preview-toggle"
          className="mt-3 w-full text-center text-xs font-semibold text-brand-800 hover:underline"
        >
          {waOpen ? 'اقفل الرسالة' : 'أو شوف الرسالة اللي بتتبعت على واتساب'}
        </button>
        {waOpen ? (
          <div className="mt-2 rounded-control border border-line bg-black/[0.02] p-3">
            <p className="text-[11px] leading-relaxed text-black/50">دي الرسالة بالظبط اللي هتتبعت. راجعها قبل ما تفتح واتساب.</p>
            <pre data-testid="wa-message" className="mt-2 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-black/75">{waText}</pre>
            <WhatsAppOrderButton text={waText} items={totals.lines.map((line) => ({ id: line.product.id, qty: line.qty }))} disabled={totals.belowMin} />
          </div>
        ) : null}
        <Link href="/shop" className="mt-2 block text-center text-xs font-semibold text-brand-800 hover:underline">كمّل تسوق</Link>
        <p className="mt-3 text-center text-[11px] text-black/40">طلب تجريبي: مفيش دفع حقيقي.</p>
      </aside>
    </div>
  );
}
