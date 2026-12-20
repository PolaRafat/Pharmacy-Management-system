import { fail } from '@/lib/http';
import { query } from '@/lib/db';
import { currentCustomer } from '@/lib/session';
import { cairoDay, cairoTime } from '@/lib/order-tracking';

interface ReceiptOrder {
  no: string; created_at: string; status: string; payment: string;
  subtotal: number; delivery_fee: number; total: number;
}

/** A plain-text receipt the customer can save; the printable page is the same content laid out. */
export async function GET(_request: Request, { params }: { params: Promise<{ no: string }> }): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return fail('unauthorized', 401);
  const { no } = await params;
  const orderNo = decodeURIComponent(no);
  const rows = await query<ReceiptOrder>(
    `select no, created_at::text, status, payment, subtotal::float as subtotal, delivery_fee::float as delivery_fee, total::float as total
       from pharmacy.orders where no = $1 and customer_id = $2`,
    [orderNo, customer.id],
  );
  const order = rows[0];
  if (!order) return fail('not_found', 404);
  const items = await query<{ name: string; qty: number; price: number; line_total: number }>(
    'select name, qty, price::float as price, line_total::float as line_total from pharmacy.order_items where order_id = (select id from pharmacy.orders where no = $1) order by id',
    [orderNo],
  );
  const money = (value: number) => `${value.toFixed(2)} EGP`;
  const lines = [
    'صيدلية النموذج (نموذج تجريبي)',
    `فاتورة الطلب ${order.no}`,
    `${cairoDay(new Date(order.created_at))} - ${cairoTime(new Date(order.created_at))}`,
    '',
    ...items.map((item) => `${item.qty} x ${item.name} @ ${money(item.price)} = ${money(item.line_total)}`),
    '',
    `المجموع: ${money(order.subtotal)}`,
    `التوصيل: ${order.delivery_fee === 0 ? 'مجاني' : money(order.delivery_fee)}`,
    `الإجمالي: ${money(order.total)}`,
    `الحالة: ${order.status}`,
    '',
    'ده طلب تجريبي على موقع نموذجي، مش فاتورة حقيقية ومفيش دفع حقيقي.',
  ];
  return new Response(lines.join('\n'), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename="receipt-${order.no}.txt"`,
      'cache-control': 'no-store',
    },
  });
}
