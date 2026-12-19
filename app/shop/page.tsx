import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ShopGrid } from '@/components/storefront/ShopGrid';
import { StoreFooter } from '@/components/storefront/StoreFooter';
import { StoreHeader } from '@/components/storefront/StoreHeader';
import { getPharmacySettings, listCategories, listProducts } from '@/lib/queries';
import { navCategories } from '@/lib/storefront';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'كل المنتجات — صيدلية النموذج' };

export default async function ShopPage() {
  const [products, categories, pharmacy] = await Promise.all([listProducts(), listCategories(), getPharmacySettings()]);
  return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية: النموذج بيحفظ رقم مقنّع ومش بيحفظ العنوان خالص.
      </div>
      <StoreHeader pharmacy={pharmacy} nav={navCategories(products, categories)} />
      <main className="sf-container py-6 sm:py-8">
        <nav aria-label="مسار التنقل" className="mb-4 flex items-center gap-1.5 text-[11.5px] text-black/45">
          <a href="/" className="hover:text-brand-800">الرئيسية</a>
          <span aria-hidden="true">/</span>
          <span className="text-black/70">كل المنتجات</span>
        </nav>
        <div className="mb-6">
          <h1 className="sf-heading">اتسوق من كل المنتجات</h1>
          <p className="mt-1.5 text-[13px] text-black/50">الأسعار زي ما هي في الفرع. الصور توضيحية.</p>
        </div>
        <Suspense fallback={<p className="text-sm text-black/50">بيحمّل…</p>}>
          <ShopGrid products={products} categories={categories} />
        </Suspense>
      </main>
      <StoreFooter pharmacy={pharmacy} />
    </div>
  );
}
