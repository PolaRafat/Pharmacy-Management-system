'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useCart } from '@/components/storefront/cart-store';
import { buildEnquiryMessage, whatsappUrl, WHATSAPP_DISPLAY, WHATSAPP_IS_DEMO } from '@/lib/whatsapp';

export function StoreHeader({ pharmacy, nav }: { pharmacy: { name: string; branch: string }; nav: { id: string; label: string }[] }) {
  const { count } = useCart();
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get('q') ?? '');

  useEffect(() => { setQuery(params.get('q') ?? ''); }, [params]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const needle = query.trim();
    router.push(needle ? `/shop?q=${encodeURIComponent(needle)}` : '/shop');
  };

  return (
    <header className="sticky top-0 z-30 bg-white">
      <div className="sf-container flex items-center gap-4 py-3">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <span aria-hidden="true" className="grid size-9 place-items-center rounded-[6px] bg-leaf-500 text-white">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-4.6 7-10a7 7 0 1 0-14 0c0 5.4 7 10 7 10Z" /><path d="M12 8v6M9 11h6" /></svg>
          </span>
          <span className="leading-tight">
            <span className="block text-[17px] font-bold tracking-tight text-leaf-700">{pharmacy.name}</span>
            <span className="block text-[10px] text-black/45">{pharmacy.branch || 'صيدلية'}</span>
          </span>
        </Link>

        <form onSubmit={submit} className="relative mx-auto hidden w-full max-w-xl md:block">
          <span className="sr-only">بحث في المنتجات</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="sf-input-pill" placeholder="ابحث عن دوا أو مستلزم طبي…" aria-label="بحث في المنتجات" />
          <button type="submit" className="absolute end-1.5 top-1.5 rounded-full bg-leaf-500 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-leaf-600">بحث</button>
        </form>

        <div className="ms-auto flex items-center gap-2 sm:gap-3">
          <a
            href={whatsappUrl(buildEnquiryMessage())}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="wa-float"
            title={WHATSAPP_IS_DEMO ? `رقم تجريبي: ${WHATSAPP_DISPLAY}` : WHATSAPP_DISPLAY}
            aria-label={`اطلب على واتساب، ${WHATSAPP_IS_DEMO ? `رقم تجريبي: ${WHATSAPP_DISPLAY}` : WHATSAPP_DISPLAY}`}
            className="flex items-center gap-2 rounded-full bg-[#25d366] px-2.5 py-2 text-white shadow-sm transition hover:bg-[#1ebe5b] sm:px-3 sm:py-1.5"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.46 1.32 4.97L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2Zm5.8 14.03c-.24.68-1.4 1.3-1.94 1.35-.54.05-1.04.24-3.5-.72-2.96-1.17-4.83-4.22-4.98-4.42-.15-.2-1.18-1.57-1.18-3s.75-2.13 1.02-2.42c.27-.29.58-.36.78-.36.2 0 .4 0 .57.01.19.01.44-.07.68.52.25.6.85 2.07.93 2.22.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.61.17.3.76 1.26 1.63 2.04 1.12 1 2.06 1.31 2.36 1.46.3.15.47.13.65-.08.17-.2.74-.86.94-1.16.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.5.22.57.35.07.12.07.72-.17 1.4Z" />
            </svg>
            <span className="hidden text-[13px] font-bold leading-tight sm:block">
              اطلب على واتساب
              <span className="block text-[10px] font-normal text-white/85">{WHATSAPP_IS_DEMO ? `رقم تجريبي: ${WHATSAPP_DISPLAY}` : ''}</span>
            </span>
          </a>
          <Link href="/account" className="hidden items-center gap-1.5 text-[13px] font-semibold text-black/65 transition hover:text-leaf-700 sm:flex">
            <span>دخول</span>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
          </Link>
          <Link href="/cart" className="relative grid size-10 place-items-center text-black/70 transition hover:text-leaf-700" aria-label={`السلة، ${count} قطعة`}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h2l2.2 10.2a2 2 0 0 0 2 1.6h7.2a2 2 0 0 0 2-1.6L21 8H7" /><circle cx="10.5" cy="20" r="1.2" /><circle cx="18" cy="20" r="1.2" /></svg>
            {count > 0 ? <span className="num absolute -top-0.5 end-0 grid size-4 place-items-center rounded-full bg-leaf-500 text-[9px] font-bold text-white">{count}</span> : null}
          </Link>
        </div>
      </div>

      <div className="bg-leaf-500">
        <div className="sf-container sf-scroll-x flex snap-x items-center gap-5 overflow-x-auto py-0.5">
          <Link href="/shop" className="sf-navlink">كل المنتجات</Link>
          {nav.map((item) => (
            <Link key={item.id} href={`/shop?cat=${item.id}`} className="sf-navlink">{item.label}</Link>
          ))}
          <Link href="/account" className="sf-navlink ms-auto hidden sm:block">طلباتي</Link>
        </div>
      </div>

      <form onSubmit={submit} className="sf-container py-2 md:hidden">
        <div className="relative">
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="sf-input-pill h-10 pe-24 text-[13px]" placeholder="ابحث عن دوا…" aria-label="بحث في المنتجات" />
          <button type="submit" className="absolute end-1 top-1 rounded-full bg-leaf-500 px-3 py-1.5 text-[11px] font-semibold text-white">بحث</button>
        </div>
      </form>
    </header>
  );
}
