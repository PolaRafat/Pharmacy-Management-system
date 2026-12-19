'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useCart } from '@/components/storefront/cart-store';

export function AddToCart({ id, inStock }: { id: string; inStock: boolean }) {
  const { items, add, setQty } = useCart();
  const qty = items[id] ?? 0;
  const [added, setAdded] = useState(false);
  if (!inStock) {
    return <div className="rounded-control border border-line bg-black/[0.02] px-4 py-3 text-sm text-black/50">الصنف ده مش متاح للطلب دلوقتي.</div>;
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-control border border-line">
          <button type="button" className="px-3 py-2 text-lg leading-none text-black/60 disabled:opacity-40" disabled={qty === 0} onClick={() => setQty(id, qty - 1)} aria-label="أنقص الكمية">−</button>
          <span className="num w-10 text-center text-sm font-semibold">{qty}</span>
          <button type="button" className="px-3 py-2 text-lg leading-none text-black/60" onClick={() => { add(id); setAdded(true); }} aria-label="زيد الكمية">+</button>
        </div>
        <button type="button" className="btn-primary flex-1 px-5 py-2.5 sm:flex-none" onClick={() => { add(id); setAdded(true); }}>
          {qty > 0 ? 'زوّد واحدة للسلة' : 'أضف للسلة'}
        </button>
        {qty > 0 ? <Link href="/cart" className="btn-secondary px-4 py-2.5">روح للسلة</Link> : null}
      </div>
      {added && qty > 0 ? <p className="text-xs text-brand-800">في السلة {qty} قطعة.</p> : null}
    </div>
  );
}
