'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useCart } from '@/components/storefront/cart-store';

export function StoreHeader({ pharmacy, nav }: { pharmacy: { name: string; branch: string }; nav: { id: string; label: string }[] }) {
  const { count } = useCart();
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [open, setOpen] = useState(false);

  useEffect(() => { setQuery(params.get('q') ?? ''); }, [params]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const needle = query.trim();
    router.push(needle ? `/shop?q=${encodeURIComponent(needle)}` : '/shop');
    setOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
      <div className="sf-container flex items-center gap-3 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <span aria-hidden="true" className="grid size-10 place-items-center rounded-control bg-brand-600 text-white">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-4.6 7-10a7 7 0 1 0-14 0c0 5.4 7 10 7 10Z" /><path d="M12 8v6M9 11h6" /></svg>
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-bold">{pharmacy.name}</span>
            <span className="block text-[11px] text-black/50">{pharmacy.branch || 'صيدلية'}</span>
          </span>
        </Link>

        <nav aria-label="أقسام المتجر" className="mx-auto hidden items-center gap-0.5 xl:flex">
          <Link className="whitespace-nowrap rounded-control px-2 py-2 text-[12.5px] font-semibold text-black/70 transition hover:bg-brand-50 hover:text-brand-800" href="/shop">كل المنتجات</Link>
          {nav.map((item) => (
            <Link key={item.id} className="whitespace-nowrap rounded-control px-2 py-2 text-[12.5px] font-semibold text-black/70 transition hover:bg-brand-50 hover:text-brand-800" href={`/shop?cat=${item.id}`}>
              {item.label}
            </Link>
          ))}
        </nav>

        <form onSubmit={submit} className="relative ms-auto hidden w-full max-w-[240px] md:block xl:ms-0">
          <span className="sr-only">بحث في المنتجات</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="input h-10 pe-10 text-sm" placeholder="دوّر على دوا…" aria-label="بحث في المنتجات" />
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-black/35">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></svg>
          </span>
        </form>

        <button type="button" onClick={() => setOpen((value) => !value)} className="btn-secondary btn-sm ms-auto md:hidden" aria-label="بحث" aria-expanded={open}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></svg>
        </button>

        <Link href="/account" className="btn-secondary btn-sm gap-1.5" aria-label="حسابي">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
          <span className="hidden sm:inline">حسابي</span>
        </Link>

        <Link href="/cart" className="btn-primary btn-sm gap-2" aria-label={`السلة، ${count} قطعة`}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h2l2.2 10.2a2 2 0 0 0 2 1.6h7.2a2 2 0 0 0 2-1.6L21 8H7" /><circle cx="10.5" cy="20" r="1.2" /><circle cx="18" cy="20" r="1.2" /></svg>
          <span className="hidden sm:inline">السلة</span>
          <span className="rounded-full bg-white/25 px-1.5 text-[11px] leading-5">{count}</span>
        </Link>
      </div>

      {open ? <div className="sf-container pb-3 md:hidden">
        <form onSubmit={submit} className="relative">
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="input h-11 pe-10 text-sm" placeholder="دوّر على دوا…" aria-label="بحث في المنتجات" autoFocus />
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center text-black/35">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.2-3.2" /></svg>
          </span>
        </form>
      </div> : null}

      <div className="sf-scroll-x flex gap-1 overflow-x-auto border-t border-line px-4 py-2 xl:hidden">
        <Link href="/shop" className="sf-chip shrink-0">كل المنتجات</Link>
        {nav.map((item) => (
          <Link key={item.id} href={`/shop?cat=${item.id}`} className="sf-chip shrink-0">{item.label}</Link>
        ))}
      </div>
    </header>
  );
}
