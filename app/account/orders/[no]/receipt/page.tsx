import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PrintButton } from '@/components/storefront/PrintButton';
import { query } from '@/lib/db';
import { cairoDay, cairoTime } from '@/lib/order-tracking';
import { currentCustomer } from '@/lib/session';
import { money } from '@/lib/storefront';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'فاتورة الطلب — صيدلية النموذج' };

interface ReceiptRow {
  no: string; created_at: string; status: string; payment: string;
  subtotal: number; delivery_fee: number; total: number;
}

export default async function ReceiptPage({ params }: { params: Promise<{ no: string }> }) {
  const customer = await currentCustomer();
  if (!customer) redirect('/account');
  const { no } = await params;
  const orderNo = decodeURIComponent(no);
  const rows = await query<ReceiptRow>(
    `select no, created_at::text, status, payment, subtotal::float as subtotal, delivery_fee::float as delivery_fee, total::float as total
       from pharmacy.orders where no = $1 and customer_id = $2`,
    [orderNo, customer.id],
  );
  const order = rows[0];
  const items = order ? await query<{ name: string; qty: number; price: number; line_total: number }>(
    'select name, qty, price::float as price, line_total::float as line_total from pharmacy.order_items where order_id = (select id from pharmacy.orders where no = $1) order by id',
    [orderNo],
  ) : [];

  if (!order) {
    return <main className="mx-auto max-w-xl p-8 text-center text-sm">مفيش طلب بالرقم ده على حسابك.</main>;
  }

  return (
    <main className="mx-auto max-w-xl bg-white p-6 print:p-0">
      <div className="mb-4 flex items-center justify-between gap-2 print:hidden">
        <Link href={`/account/orders/${order.no}`} className="text-xs font-semibold text-brand-800 hover:underline">رجوع للطلب</Link>
        <div className="flex items-center gap-2">
          <a href={`/api/orders/${order.no}/receipt`} className="btn-secondary btn-sm">نزّل الفاتورة</a>
          <PrintButton />
        </div>
      </div>
      <div className="rounded-card border border-line p-5 print:border-0">
        <p className="text-base font-bold">صيدلية النموذج</p>
        <p className="text-[11px] text-black/50">نموذج تجريبي، مش فاتورة حقيقية ومفيش دفع حقيقي.</p>
        <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs">
          <span>فاتورة الطلب <bdi dir="ltr" className="num">{order.no}</bdi></span>
          <span>{cairoDay(new Date(order.created_at))} · {cairoTime(new Date(order.created_at))}</span>
        </div>
        <table className="mt-4 w-full text-xs">
          <thead><tr className="border-y border-line text-[11px] text-black/55"><th className="py-1 text-start">الصنف</th><th className="py-1 text-center">الكمية</th><th className="py-1 text-center">السعر</th><th className="py-1 text-end">الإجمالي</th></tr></thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={index} className="border-b border-line/60">
                <td className="py-1.5">{item.name}</td>
                <td className="num py-1.5 text-center">{item.qty}</td>
                <td className="num py-1.5 text-center">{money(item.price)}</td>
                <td className="num py-1.5 text-end">{money(item.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="mt-3 space-y-1 text-xs">
          <div className="flex justify-between"><dt>المجموع</dt><dd className="num">{money(order.subtotal)}</dd></div>
          <div className="flex justify-between"><dt>التوصيل</dt><dd className="num">{order.delivery_fee === 0 ? 'مجاني' : money(order.delivery_fee)}</dd></div>
          <div className="flex justify-between border-t border-line pt-1 text-sm font-bold"><dt>الإجمالي</dt><dd className="num">{money(order.total)}</dd></div>
        </dl>
        <p className="mt-3 text-[11px] text-black/45">الدفع: {order.payment === 'wallet' ? 'محفظة إلكترونية (للعرض)' : 'كاش عند الاستلام'}</p>
      </div>
    </main>
  );
}
