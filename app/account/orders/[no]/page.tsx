import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { OrderTracking } from '@/components/storefront/OrderTracking';
import { StoreFooter } from '@/components/storefront/StoreFooter';
import { StoreHeader } from '@/components/storefront/StoreHeader';
import { query } from '@/lib/db';
import { DELIVERY } from '@/lib/orders';
import { getPharmacySettings, listCategories, listProducts } from '@/lib/queries';
import { currentCustomer } from '@/lib/session';
import { navCategories } from '@/lib/storefront';
import type { OrderItemRow } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'تفاصيل الطلب — صيدلية النموذج' };

interface TrackRow {
  id: string; no: string; status: string; stock_moved: boolean; created_at: string;
  delivery_slot: string | null; subtotal: number; delivery_fee: number; total: number; payment: string;
}

export default async function OrderPage({ params }: { params: Promise<{ no: string }> }) {
  const customer = await currentCustomer();
  if (!customer) redirect('/account');
  const { no } = await params;
  const orderNo = decodeURIComponent(no);

  const [rows, pharmacy, products, categories] = await Promise.all([
    query<TrackRow>(
      `select id, no, status, stock_moved, created_at::text, delivery_slot::text,
              subtotal::float as subtotal, delivery_fee::float as delivery_fee, total::float as total, payment
         from pharmacy.orders where no = $1 and customer_id = $2`,
      [orderNo, customer.id],
    ),
    getPharmacySettings(), listProducts(), listCategories(),
  ]);
  const order = rows[0];

  return (
    <div className="min-h-screen bg-white">
      <div className="bg-ink px-4 py-2 text-center text-[11px] leading-relaxed text-brand-100 sm:text-xs">
        ده نموذج تجريبي، مش صيدلية حقيقية. متكتبش بياناتك الحقيقية.
      </div>
      <StoreHeader pharmacy={pharmacy} nav={navCategories(products, categories)} />
      <main className="sf-container py-6 sm:py-8">
        <nav aria-label="مسار التنقل" className="mb-3 flex items-center gap-1.5 text-[11px] text-black/45">
          <Link href="/account" className="hover:text-brand-800">حسابي</Link>
          <span aria-hidden="true">/</span>
          <span className="text-black/70">{order ? order.no : 'الطلب'}</span>
        </nav>
        {order ? (
          <>
            <h1 className="sf-h2 mb-1">الطلب <bdi dir="ltr">{order.no}</bdi></h1>
            <p className="mb-5 text-xs text-black/50">طلبات تجريبية: مفيش توصيل ولا دفع حقيقي.</p>
            <OrderTracking
              order={{
                no: order.no, status: order.status, stock_moved: order.stock_moved,
                created_at: order.created_at, delivery_slot: order.delivery_slot,
                subtotal: order.subtotal, delivery_fee: order.delivery_fee, total: order.total, payment: order.payment,
              }}
              items={await query<OrderItemRow>(
                'select order_id, product_id, medicine_id, name, price::float as price, qty, line_total::float as line_total from pharmacy.order_items where order_id = $1 order by id',
                [order.id],
              )}
              rules={DELIVERY}
            />
          </>
        ) : (
          <div className="rounded-card border border-line bg-white p-8 text-center">
            <p className="text-sm font-semibold text-black/70">مفيش طلب بالرقم ده على حسابك</p>
            <Link href="/account" className="btn-primary mt-4 inline-flex">ارجع لحسابك</Link>
          </div>
        )}
      </main>
      <StoreFooter pharmacy={pharmacy} />
    </div>
  );
}
