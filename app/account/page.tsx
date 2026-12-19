import type { Metadata } from 'next';
import { AccountView } from '@/components/storefront/AccountView';
import { StoreFooter } from '@/components/storefront/StoreFooter';
import { StoreHeader } from '@/components/storefront/StoreHeader';
import { getPharmacySettings, listCategories, listProducts } from '@/lib/queries';
import { navCategories } from '@/lib/storefront';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'حسابي — صيدلية النموذج' };

export default async function AccountPage() {
  const [products, categories, pharmacy] = await Promise.all([listProducts(), listCategories(), getPharmacySettings()]);
    return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية.
      </div>
      <StoreHeader pharmacy={pharmacy} nav={navCategories(products, categories)} />
      <main className="sf-container py-6 sm:py-8">
        <h1 className="sf-h2 mb-5">حسابي وطلباتي</h1>
        <AccountView />
      </main>
      <StoreFooter pharmacy={pharmacy} />
    </div>
  );
}
