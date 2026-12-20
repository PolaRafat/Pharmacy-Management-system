'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCart } from '@/components/storefront/cart-store';
import { Price, Stars } from '@/components/storefront/Stars';

import type { Product } from '@/lib/types';
export { money } from '@/lib/storefront';

export function ProductCard({ product, compact = false }: { product: Product; compact?: boolean }) {
  const { add, items } = useCart();
  const inCart = items[product.id] ?? 0;
  return (
    <article className="sf-card group flex flex-col overflow-hidden">
      <Link href={`/product/${product.id}`} className="relative block aspect-square bg-white">
        <Image src={`/photos/${product.id}.jpg`} alt={product.name_ar} fill sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, 25vw" className="object-contain p-3" />
        {!product.inStock ? (
          <span className="absolute top-2 start-2 rounded-[3px] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-danger-700">خلص</span>
        ) : null}
      </Link>
      <div className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
        <Stars rating={product.rating} count={product.ratingCount} />
        <Link href={`/product/${product.id}`} className="mt-1.5 text-[13px] font-bold leading-snug hover:text-leaf-700">{product.name_ar}</Link>
        {!compact ? <p className="mt-0.5 text-[11px] text-black/45">{product.brand ?? 'بدون ماركة'}{product.size ? ` · ${product.size}` : ''}</p> : null}
        <div className="mt-auto flex items-center justify-between gap-2 pt-2.5">
          <div className="min-w-0 flex-1">
            <Price price={product.price} compareAt={product.compareAt} stacked />
          </div>
          {product.inStock ? (
            <button type="button" className="sf-btn-cart relative" onClick={() => add(product.id)} aria-label={`أضف ${product.name_ar} للسلة`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h2l2.2 10.2a2 2 0 0 0 2 1.6h7.2a2 2 0 0 0 2-1.6L21 8H7" /><circle cx="10.5" cy="20" r="1.2" /><circle cx="18" cy="20" r="1.2" /></svg>
              {inCart > 0 ? <span className="absolute -top-1 -end-1 grid size-4 place-items-center rounded-full bg-ink text-[9px] font-bold text-white">{inCart}</span> : null}
            </button>
          ) : (
            <span className="text-[11px] font-semibold text-black/35">غير متاح</span>
          )}
        </div>
      </div>
    </article>
  );
}
