'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ProductCard } from '@/components/storefront/ProductCard';
import { Price, Stars } from '@/components/storefront/Stars';
import { ShopFilters, type FilterState } from '@/components/storefront/ShopFilters';
import { categoryLabel, facetCounts, money, navCategories, priceBounds } from '@/lib/storefront';
import { useCart } from '@/components/storefront/cart-store';
import type { Category, Product } from '@/lib/types';

type Sort = 'newest' | 'recommended' | 'name' | 'price-asc' | 'price-desc';
type View = 'grid' | 'list';

export function ShopGrid({ products, categories }: { products: Product[]; categories: Category[] }) {
  const params = useSearchParams();
  const { add } = useCart();
  const bounds = useMemo(() => priceBounds(products), [products]);
  const initialBrand = params.get('brand');
  const [state, setState] = useState<FilterState>({
    cat: params.get('cat') ?? 'all',
    brands: initialBrand ? [initialBrand] : [],
    forms: [],
    min: bounds.min,
    max: bounds.max,
    stockOnly: false,
  });
  const [sort, setSort] = useState<Sort>('newest');
  const [view, setView] = useState<View>('grid');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = (params.get('q') ?? '').trim();

  const catOptions = useMemo(() => navCategories(products, categories), [products, categories]);
  const brandOptions = useMemo(() => facetCounts(products, 'brand'), [products]);
  const formOptions = useMemo(() => facetCounts(products, 'form'), [products]);

  const visible = useMemo(() => {
    const list = products.filter((product) => {
      if (state.cat !== 'all' && product.cat !== state.cat) return false;
      if (state.brands.length > 0 && (!product.brand || !state.brands.includes(product.brand))) return false;
      if (state.forms.length > 0 && (!product.form || !state.forms.includes(product.form))) return false;
      if (product.price < state.min || product.price > state.max) return false;
      if (state.stockOnly && !product.inStock) return false;
      if (query.length > 0) {
        const haystack = `${product.name_ar} ${product.brand ?? ''} ${product.tags ?? ''} ${product.form ?? ''}`;
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sort === 'price-asc') return a.price - b.price;
      if (sort === 'price-desc') return b.price - a.price;
      if (sort === 'name') return a.name_ar.localeCompare(b.name_ar, 'ar');
      if (sort === 'recommended') return (b.rating ?? 0) - (a.rating ?? 0) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [products, state, query, sort]);

  const reset = () => setState({ cat: 'all', brands: [], forms: [], min: bounds.min, max: bounds.max, stockOnly: false });

  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (state.cat !== 'all') chips.push({ key: `cat-${state.cat}`, label: categoryLabel(categories, state.cat), remove: () => setState((prev) => ({ ...prev, cat: 'all' })) });
  for (const brand of state.brands) chips.push({ key: `brand-${brand}`, label: brand, remove: () => setState((prev) => ({ ...prev, brands: prev.brands.filter((item) => item !== brand) })) });
  for (const form of state.forms) chips.push({ key: `form-${form}`, label: form, remove: () => setState((prev) => ({ ...prev, forms: prev.forms.filter((item) => item !== form) })) });
  if (state.min > bounds.min || state.max < bounds.max) {
    chips.push({
      key: 'price',
      label: `${money(state.min)} — ${money(state.max)}`,
      remove: () => setState((prev) => ({ ...prev, min: bounds.min, max: bounds.max })),
    });
  }
  if (state.stockOnly) chips.push({ key: 'stock', label: 'المتوفر بس', remove: () => setState((prev) => ({ ...prev, stockOnly: false })) });
  if (query) chips.push({ key: 'q', label: `بحث «${query}»`, remove: () => { window.location.href = '/shop'; } });

  return (
    <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-8">
      <aside className={`self-start lg:sticky lg:top-4 lg:order-1 ${filtersOpen ? 'order-1 block pb-24' : 'hidden'} lg:block lg:pb-0`}>
        {filtersOpen ? (
          <div className="sticky top-0 z-10 mb-2 flex items-center gap-3 rounded-[6px] border border-[#ececec] bg-white px-3 py-2.5 lg:hidden">
            <button type="button" onClick={() => setFiltersOpen(false)} aria-label="اقفل الفلاتر" className="grid size-7 shrink-0 place-items-center rounded-full border border-[#e6e6e6] text-black/50">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
            <p className="text-[14px] font-bold">الفلاتر</p>
            <p className="num text-[11.5px] text-black/50"><span data-testid="sheet-count">{visible.length}</span> منتج</p>
            <button type="button" onClick={reset} className="ms-auto text-[11.5px] font-semibold text-leaf-700">مسح الكل</button>
          </div>
        ) : null}
        <ShopFilters
          state={state}
          bounds={bounds}
          categories={catOptions}
          brands={brandOptions}
          forms={formOptions}
          total={products.length}
          onCat={(cat) => setState((prev) => ({ ...prev, cat }))}
          onToggleBrand={(brand) => setState((prev) => ({ ...prev, brands: prev.brands.includes(brand) ? prev.brands.filter((item) => item !== brand) : [...prev.brands, brand] }))}
          onToggleForm={(form) => setState((prev) => ({ ...prev, forms: prev.forms.includes(form) ? prev.forms.filter((item) => item !== form) : [...prev.forms, form] }))}
          onPrice={(edge, value) => setState((prev) => ({ ...prev, [edge]: Math.max(bounds.min, Math.min(bounds.max, value)) }))}
          onStockOnly={(stockOnly) => setState((prev) => ({ ...prev, stockOnly }))}
          onReset={reset}
        />
        {filtersOpen ? (
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#ececec] bg-white px-4 py-3 lg:hidden">
            <button type="button" onClick={() => setFiltersOpen(false)} data-testid="sheet-apply" className="h-11 w-full rounded-full bg-leaf-500 text-[13.5px] font-bold text-white transition hover:bg-leaf-600">
              اعرض <span className="num">{visible.length}</span> منتج
            </button>
          </div>
        ) : null}
      </aside>

      <div className="order-1 lg:order-2">
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" onClick={() => setFiltersOpen((open) => !open)} data-testid="filters-toggle" aria-expanded={filtersOpen} className="inline-flex items-center gap-1.5 rounded-[4px] border border-[#e6e6e6] px-2.5 py-1.5 text-[12px] font-semibold text-black/70 lg:hidden">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
            الفلاتر
            {chips.length > 0 ? <span className="num rounded-full bg-leaf-500 px-1.5 text-[10px] font-bold text-white">{chips.length}</span> : null}
          </button>
          <p className="text-[12.5px] text-black/55">
            عرض <span className="num font-semibold text-ink" data-testid="result-count">{visible.length}</span> من <span className="num">{products.length}</span> منتج
          </p>
          <label className="relative">
            <span className="sr-only">ترتيب</span>
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="h-9 appearance-none rounded-full border border-[#e2e2e2] bg-white ps-4 pe-9 text-[12.5px] text-black/70 outline-none focus:border-leaf-200">
              <option value="newest">الأحدث أولاً</option>
              <option value="recommended">المقترح</option>
              <option value="name">الاسم</option>
              <option value="price-asc">السعر: من الأقل</option>
              <option value="price-desc">السعر: من الأعلى</option>
            </select>
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-black/40">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="m6 9 6 6 6-6" /></svg>
            </span>
          </label>
          <div className="hidden overflow-hidden rounded-[4px] border border-[#e6e6e6] sm:flex">
            <button type="button" onClick={() => setView('grid')} aria-label="عرض شبكة" aria-pressed={view === 'grid'} className={`px-2 py-1.5 ${view === 'grid' ? 'bg-leaf-50 text-leaf-600' : 'bg-white text-black/35'}`}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="3" width="8" height="8" rx="1" /><rect x="13" y="3" width="8" height="8" rx="1" /><rect x="3" y="13" width="8" height="8" rx="1" /><rect x="13" y="13" width="8" height="8" rx="1" /></svg>
            </button>
            <button type="button" onClick={() => setView('list')} aria-label="عرض قائمة" aria-pressed={view === 'list'} className={`px-2 py-1.5 ${view === 'list' ? 'bg-leaf-50 text-leaf-600' : 'bg-white text-black/35'}`}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="4" width="18" height="3" rx="1" /><rect x="3" y="10.5" width="18" height="3" rx="1" /><rect x="3" y="17" width="18" height="3" rx="1" /></svg>
            </button>
          </div>
        </div>

        <div className={`mb-4 border-b border-[#f0f0f0] ${chips.length > 0 ? 'flex flex-wrap items-center gap-1.5 pb-3' : 'pb-3'}`} data-testid="chips">
          {chips.map((chip) => (
            <button key={chip.key} type="button" onClick={chip.remove} data-testid="chip" className="inline-flex items-center gap-1.5 rounded-full border border-[#e4e4e4] bg-white px-2.5 py-1 text-[11.5px] text-black/70 transition hover:border-leaf-200 hover:text-leaf-700">
              <span>{chip.label}</span>
              <span aria-hidden="true" className="text-[13px] leading-none text-black/35">×</span>
            </button>
          ))}
          {chips.length > 0 ? (
            <button type="button" onClick={reset} className="ms-1 text-[11.5px] font-semibold text-leaf-700 hover:underline">مسح الكل</button>
          ) : null}
        </div>

        {visible.length === 0 ? (
          <div className="rounded-card border border-line bg-white p-10 text-center" data-testid="empty">
            <p className="text-sm font-semibold text-black/70">مفيش نتايج للفلاتر دي.</p>
            <p className="mt-1 text-xs text-black/50">جرّب توسّع نطاق السعر، أو شيل فلتر الماركة.</p>
            <button type="button" onClick={reset} className="btn-secondary btn-sm mt-4">شيل الفلاتر</button>
          </div>
        ) : view === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visible.map((product) => (
              <div key={product.id} className="contents" data-testid="grid-item" data-price={product.price} data-brand={product.brand ?? ''} data-form={product.form ?? ''} data-cat={product.cat ?? ''}>
                <ProductCard product={product} />
              </div>
            ))}
          </div>
        ) : (
          <ul className="space-y-3">
            {visible.map((product) => (
              <li key={product.id} className="flex gap-3 rounded-card border border-line bg-white p-3" data-testid="list-item" data-price={product.price}>
                <Link href={`/product/${product.id}`} className="relative size-24 shrink-0 overflow-hidden rounded-control bg-brand-50 sm:size-28">
                  <Image src={`/photos/${product.id}.jpg`} alt={product.name_ar} fill sizes="120px" className="object-contain p-2" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <Link href={`/product/${product.id}`} className="text-sm font-bold hover:text-leaf-700">{product.name_ar}</Link>
                  <p className="mt-0.5 text-[11px] text-black/50">{product.brand ?? 'بدون ماركة'}{product.size ? ` · ${product.size}` : ''}{product.form ? ` · ${product.form}` : ''}</p>
                  <div className="mt-1"><Stars rating={product.rating} count={product.ratingCount} /></div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-black/45">{product.tags ?? ''}</p>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                    <div className="min-w-0 flex-1">
                      <Price price={product.price} compareAt={product.compareAt} stacked />
                    </div>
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
