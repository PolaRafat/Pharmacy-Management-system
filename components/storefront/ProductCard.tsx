'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCart } from '@/components/storefront/cart-store';
import { money } from '@/lib/storefront';
import type { Product } from '@/lib/types';

export { money } from '@/lib/storefront';

export function ProductCard({ product, compact = false }: { product: Product; compact?: boolean }) {
  const { add, items } = useCart();
  const inCart = items[product.id] ?? 0;
  return (
    <article className="sf-card group">
      <Link href={`/product/${product.id}`} className="relative block aspect-square bg-brand-50">
        <Image src={`/photos/${product.id}.jpg`} alt={product.name_ar} fill sizes="(max-width: 639px) 50vw, (max-width: 1023px) 33vw, 25vw" className="object-cover transition duration-300 group-hover:scale-[1.02]" />
        <span className={`absolute top-2 start-2 rounded-full px-2 py-0.5 text-[10px] font-semibold ${product.inStock ? 'bg-white/90 text-brand-800' : 'bg-danger-50 text-danger-700'}`}>
          {product.inStock ? 'متوفر' : 'خلص'}
        </span>
      </Link>
      <div className="flex flex-1 flex-col p-3">
        <Link href={`/product/${product.id}`} className="text-sm font-bold leading-snug hover:text-brand-800">{product.name_ar}</Link>
        <p className="mt-1 text-[11px] text-black/50">{product.brand ?? 'بدون ماركة'}{product.size ? ` · ${product.size}` : ''}</p>
        {!compact ? <p className="mt-1 text-[11px] text-black/40">{product.tags?.split(' ').slice(0, 2).join(' · ') ?? ''}</p> : null}
        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="num text-sm font-bold">{money(product.price)}</span>
          {product.inStock ? (
            <button type="button" className="btn-primary btn-sm gap-1" onClick={() => add(product.id)}>
              {inCart > 0 ? `في السلة ${inCart}` : 'أضف للسلة'}
            </button>
          ) : (
            <span className="text-[11px] font-semibold text-black/40">غير متاح</span>
          )}
        </div>
      </div>
    </article>
  );
}
