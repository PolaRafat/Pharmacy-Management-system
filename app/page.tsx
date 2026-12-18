import { Storefront } from '@/components/storefront/Storefront';
import { listCategories, listProducts } from '@/lib/queries';
import { DELIVERY } from '@/lib/orders';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [products, categories] = await Promise.all([listProducts(), listCategories()]);
  return <Storefront products={products} categories={categories} delivery={DELIVERY} />;
}
