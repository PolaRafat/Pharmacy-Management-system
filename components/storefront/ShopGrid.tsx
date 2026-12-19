'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ProductCard } from '@/components/storefront/ProductCard';
import { Price, Stars } from '@/components/storefront/Stars';
import { categoryLabel } from '@/lib/storefront';
import { useCart } from '@/components/storefront/cart-store';
import type { Category, Product } from '@/lib/types';

type Sort = 'newest' | 'name' | 'price-asc' | 'price-desc';
type View = 'grid' | 'list';

export function ShopGrid({ products, categories }: { products: Product[]; categories: Category[] }) {
  const params = useSearchParams();
  const { add } = useCart();
  const [cat, setCat] = useState<string>(params.get('cat') ?? 'all');
  const [sort, setSort] = useState<Sort>('newest');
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
      if (sort === 'name') return a.name_ar.localeCompare(b.name_ar, 'ar');
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [products, cat, query, sort, stockOnly]);

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-8">
      <aside className="order-2 lg:order-1">
        <div className="rounded-[5px] border border-[#ececec] bg-white">
          <div className="border-b border-[#f0f0f0] px-4 py-3">
            <p className="text-[15px] font-bold">أقسام المنتجات</p>
          </div>
          <ul className="divide-y divide-[#f2f2f2]">
            <li>
              <button type="button" onClick={() => setCat('all')} className={`flex w-full items-center justify-between px-4 py-2.5 text-start text-[13px] transition hover:bg-leaf-50 ${cat === 'all' ? 'font-bold text-leaf-700' : 'text-black/70'}`}>
                <span>كل الأقسام</span><span className="num text-[11px] text-black/35">{products.length}</span>
              </button>
            </li>
            {catIds.map((id) => (
              <li key={id}>
                <button type="button" onClick={() => setCat(id)} className={`flex w-full items-center justify-between px-4 py-2.5 text-start text-[13px] transition hover:bg-leaf-50 ${cat === id ? 'font-bold text-leaf-700' : 'text-black/70'}`}>
                  <span>{categoryLabel(categories, id)}</span><span className="num text-[11px] text-black/35">{counts.get(id) ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>
          <label className="flex items-center gap-2 border-t border-[#f0f0f0] px-4 py-3 text-[12px] text-black/60">
            <input type="checkbox" checked={stockOnly} onChange={(event) => setStockOnly(event.target.checked)} className="size-3.5 accent-leaf-500" />
            المتوفر بس
          </label>
        </div>
      </aside>

      <div className="order-1 lg:order-2">
        <div className="mb-4 flex flex-wrap items-center gap-3 border-b border-[#f0f0f0] pb-3">
          <div className="flex overflow-hidden rounded-[4px] border border-[#e6e6e6]">
            <button type="button" onClick={() => setView('grid')} aria-label="عرض شبكة" aria-pressed={view === 'grid'} className={`px-2 py-1.5 ${view === 'grid' ? 'bg-leaf-50 text-leaf-600' : 'bg-white text-black/35'}`}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="1" /><rect x="13" y="3" width="8" height="8" rx="1" /><rect x="3" y="13" width="8" height="8" rx="1" /><rect x="13" y="13" width="8" height="8" rx="1" /></svg>
            </button>
            <button type="button" onClick={() => setView('list')} aria-label="عرض قائمة" aria-pressed={view === 'list'} className={`px-2 py-1.5 ${view === 'list' ? 'bg-leaf-50 text-leaf-600' : 'bg-white text-black/35'}`}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="4" width="18" height="3" rx="1" /><rect x="3" y="10.5" width="18" height="3" rx="1" /><rect x="3" y="17" width="18" height="3" rx="1" /></svg>
            </button>
          </div>
          <p className="text-[12.5px] text-black/55">
            عرض <span className="num font-semibold text-ink">{visible.length}</span> من <span className="num">{products.length}</span> منتج
            {query ? <> · بحث «{query}»</> : null}
          </p>
          <label className="relative ms-auto">
            <span className="sr-only">ترتيب</span>
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="h-9 appearance-none rounded-full border border-[#e2e2e2] bg-white ps-4 pe-9 text-[12.5px] text-black/70 outline-none focus:border-leaf-200">
              <option value="newest">الأحدث أولاً</option>
              <option value="name">الاسم</option>
              <option value="price-asc">السعر: من الأقل</option>
              <option value="price-desc">السعر: من الأعلى</option>
            </select>
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-black/40">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
            </span>
          </label>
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
                  <div className="mt-1"><Stars rating={product.rating} count={product.ratingCount} /></div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-black/45">{product.tags ?? ''}</p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                    <Price price={product.price} compareAt={product.compareAt} />
                    {product.inStock
                      ? <button type="button" className="rounded-full bg-leaf-500 px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-leaf-600" onClick={() => add(product.id)}>أضف للسلة</button>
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
