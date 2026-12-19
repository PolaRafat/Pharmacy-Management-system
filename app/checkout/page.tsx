import type { Metadata } from 'next';
import { CheckoutFlow } from '@/components/storefront/CheckoutFlow';
import { StoreFooter } from '@/components/storefront/StoreFooter';
import { StoreHeader } from '@/components/storefront/StoreHeader';
import { DELIVERY } from '@/lib/orders';
import { getPharmacySettings, listCategories, listProducts } from '@/lib/queries';
import { navCategories } from '@/lib/storefront';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'إتمام الطلب — صيدلية النموذج' };

export default async function CheckoutPage() {
  const [products, categories, pharmacy] = await Promise.all([listProducts(), listCategories(), getPharmacySettings()]);
    return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية.
      </div>
      <StoreHeader pharmacy={pharmacy} nav={navCategories(products, categories)} />
      <main className="sf-container py-6 sm:py-8">
        <nav aria-label="مسار التنقل" className="mb-3 flex items-center gap-1.5 text-[11px] text-black/45">
          <a href="/" className="hover:text-brand-800">الرئيسية</a>
          <span aria-hidden="true">/</span>
          <a href="/cart" className="hover:text-brand-800">السلة</a>
          <span aria-hidden="true">/</span>
          <span className="text-black/70">إتمام الطلب</span>
        </nav>
        <h1 className="sf-h2 mb-5">إتمام الطلب</h1>
        <CheckoutFlow products={products} rules={DELIVERY} />
      </main>
      <StoreFooter pharmacy={pharmacy} />
    </div>
  );
}
