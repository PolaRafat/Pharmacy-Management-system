'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ProductCard, money } from '@/components/storefront/ProductCard';
import { categoryLabel } from '@/lib/storefront';
import { useCart } from '@/components/storefront/cart-store';
import type { Category, Product } from '@/lib/types';

type Sort = 'name' | 'price-asc' | 'price-desc';
type View = 'grid' | 'list';

export function ShopGrid({ products, categories }: { products: Product[]; categories: Category[] }) {
  const params = useSearchParams();
  const { add } = useCart();
  const [cat, setCat] = useState<string>(params.get('cat') ?? 'all');
  const [sort, setSort] = useState<Sort>('name');
  const [view, setView] = useState<View>('grid');
  const [stockOnly, setStockOnly] = useState(false);
  const query = (params.get('q') ?? '').trim();

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const product of products) if (product.cat) map.set(product.cat, (map.get(product.cat) ?? 0) + 1);
    return map;
  }, [products]);

  const catIds = useMemo(() => [...counts.keys()], [counts]);

  const visible = useMemo(() => {
    const list = products.filter((product) => {
      const matchesCat = cat === 'all' || product.cat === cat;
      const matchesText = query.length === 0 || product.name_ar.includes(query) || (product.brand ?? '').includes(query) || (product.tags ?? '').includes(query);
      const matchesStock = !stockOnly || product.inStock;
      return matchesCat && matchesText && matchesStock;
    });
    return [...list].sort((a, b) => {
      if (sort === 'price-asc') return a.price - b.price;
      if (sort === 'price-desc') return b.price - a.price;
      return a.name_ar.localeCompare(b.name_ar, 'ar');
    });
  }, [products, cat, query, sort, stockOnly]);

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-8">
      <aside className="order-2 lg:order-1">
        <div className="rounded-card border border-line bg-white p-4">
          <p className="text-xs font-bold text-black/70">الأقسام</p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>
              <button type="button" onClick={() => setCat('all')} className={`flex w-full items-center justify-between rounded-control px-2 py-1.5 text-start transition ${cat === 'all' ? 'bg-brand-50 font-semibold text-brand-800' : 'text-black/70 hover:bg-black/[0.03]'}`}>
                <span>كل الأقسام</span><span className="num text-[11px] text-black/40">{products.length}</span>
              </button>
            </li>
            {catIds.map((id) => (
              <li key={id}>
                <button type="button" onClick={() => setCat(id)} className={`flex w-full items-center justify-between rounded-control px-2 py-1.5 text-start transition ${cat === id ? 'bg-brand-50 font-semibold text-brand-800' : 'text-black/70 hover:bg-black/[0.03]'}`}>
                  <span>{categoryLabel(categories, id)}</span><span className="num text-[11px] text-black/40">{counts.get(id) ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>
          <label className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-xs text-black/60">
            <input type="checkbox" checked={stockOnly} onChange={(event) => setStockOnly(event.target.checked)} className="size-4 accent-brand-600" />
            المتوفر بس
          </label>
        </div>
      </aside>

      <div className="order-1 lg:order-2">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-black/60">
            عرض <span className="num font-semibold text-ink">{visible.length}</span> من <span className="num">{products.length}</span> منتج
            {query ? <> · بحث «{query}»</> : null}
          </p>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-black/50">
              ترتيب
              <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="input h-9 w-auto py-0 text-xs">
                <option value="name">الاسم</option>
                <option value="price-asc">السعر: من الأقل</option>
                <option value="price-desc">السعر: من الأعلى</option>
              </select>
            </label>
            <div className="flex overflow-hidden rounded-control border border-line">
              <button type="button" onClick={() => setView('grid')} aria-label="عرض شبكة" aria-pressed={view === 'grid'} className={`px-2.5 py-1.5 ${view === 'grid' ? 'bg-brand-600 text-white' : 'bg-white text-black/50'}`}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="1.5" /><rect x="13" y="3" width="8" height="8" rx="1.5" /><rect x="3" y="13" width="8" height="8" rx="1.5" /><rect x="13" y="13" width="8" height="8" rx="1.5" /></svg>
              </button>
              <button type="button" onClick={() => setView('list')} aria-label="عرض قائمة" aria-pressed={view === 'list'} className={`px-2.5 py-1.5 ${view === 'list' ? 'bg-brand-600 text-white' : 'bg-white text-black/50'}`}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="4" width="18" height="3" rx="1.5" /><rect x="3" y="10.5" width="18" height="3" rx="1.5" /><rect x="3" y="17" width="18" height="3" rx="1.5" /></svg>
              </button>
            </div>
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="rounded-card border border-line bg-white p-10 text-center">
            <p className="text-sm font-semibold text-black/70">مفيش نتايج للبحث ده.</p>
            <p className="mt-1 text-xs text-black/50">جرّب كلمة تانية، أو شيل فلتر القسم.</p>
            <button type="button" onClick={() => { setCat('all'); setStockOnly(false); }} className="btn-secondary btn-sm mt-4">شيل الفلاتر</button>
          </div>
        ) : view === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visible.map((product) => <ProductCard key={product.id} product={product} />)}
          </div>
        ) : (
          <ul className="space-y-3">
            {visible.map((product) => (
              <li key={product.id} className="flex gap-3 rounded-card border border-line bg-white p-3">
                <Link href={`/product/${product.id}`} className="relative size-24 shrink-0 overflow-hidden rounded-control bg-brand-50 sm:size-28">
                  <Image src={`/photos/${product.id}.jpg`} alt={product.name_ar} fill sizes="120px" className="object-cover" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <Link href={`/product/${product.id}`} className="text-sm font-bold hover:text-brand-800">{product.name_ar}</Link>
                  <p className="mt-0.5 text-[11px] text-black/50">{product.brand ?? 'بدون ماركة'}{product.size ? ` · ${product.size}` : ''}</p>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-black/45">{product.tags ?? ''}</p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                    <span className="num text-sm font-bold">{money(product.price)}</span>
                    {product.inStock
                      ? <button type="button" className="btn-primary btn-sm" onClick={() => add(product.id)}>أضف للسلة</button>
                      : <span className="text-[11px] font-semibold text-black/40">غير متاح</span>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
