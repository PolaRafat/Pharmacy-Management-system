import { Storefront } from '@/components/storefront/Storefront';
import { getPharmacySettings, listCategories, listProducts } from '@/lib/queries';
import { DELIVERY } from '@/lib/orders';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [products, categories, pharmacy] = await Promise.all([listProducts(), listCategories(), getPharmacySettings()]);
  return <Storefront products={products} categories={categories} delivery={DELIVERY} pharmacy={pharmacy} />;
}
