import { body, fail, json } from '@/lib/http';
import { one, pool, query } from '@/lib/db';
import { DELIVERY, parseCart, priceCart, round2 } from '@/lib/orders';
import { maskPhone } from '@/lib/phone';
import { currentCustomer } from '@/lib/session';
import type { Product } from '@/lib/types';

interface WhatsAppOrderBody extends Record<string, unknown> {
  items: { id: string; qty: number }[];
  ref?: string;
}

interface ExistingOrder {
  id: string;
  no: string;
}

/**
 * Records a WhatsApp order before the customer is handed to wa.me. A guest is
 * allowed (orders.customer_id is nullable); when someone is signed in their name
 * and masked phone are copied in. No stock moves here: the row waits in the
 * 'whatsapp' queue until the pharmacist accepts it, which deducts stock exactly
 * like a normal order.
 */
export async function POST(request: Request): Promise<Response> {
  const input = await body<WhatsAppOrderBody>(request);
  const cart = parseCart(input.items);
  if (!cart) return fail('bad_cart');

  const ref = typeof input.ref === 'string' && input.ref.trim() ? input.ref.trim().slice(0, 64) : null;
  if (ref) {
    const existing = await one<ExistingOrder>('select id, no from pharmacy.orders where client_ref = $1', [ref]);
    if (existing) return json({ order: { id: existing.id, no: existing.no, status: 'whatsapp' } });
  }

  const ids = cart.map((line) => line.id);
  const products = await query<Product>(
    `select id, name_ar, brand, size, cat, price::float as price, tags, medicine_id, null::int as stock, true as in_stock
       from pharmacy.store_products
      where id = any($1) and active`,
    [ids],
  );
  if (products.length !== ids.length) return fail('unknown_item');

  const totals = priceCart(cart, products, DELIVERY);
  if (totals.lines.length === 0) return fail('empty_cart');
  if (totals.belowMin) return fail('below_minimum', 400, { minimum: DELIVERY.minOrder, subtotal: totals.subtotal });

  const customer = await currentCustomer();
  const client = await pool().connect();
  try {
    await client.query('begin');
    const seqRow = await client.query<{ n: string }>("select nextval('pharmacy.order_no_seq')::text as n");
    const seq = seqRow.rows[0]?.n ?? '0';
    const id = `ord${seq}`;
    const no = `ORD-${seq}`;

    await client.query(
      `insert into pharmacy.orders
         (id, no, customer_id, customer_name, phone, address_line, address_area, address_city,
          note, subtotal, delivery_fee, total, payment, status, client_ref)
       values ($1,$2,$3,$4,$5,null,null,null,$6,$7,$8,$9,'cod','whatsapp',$10)`,
      [
        id,
        no,
        customer?.id ?? null,
        customer?.name ?? null,
        customer?.phone ? maskPhone(customer.phone) : null,
        'طلب واتساب',
        totals.subtotal,
        totals.fee,
        round2(totals.total),
        ref,
      ],
    );

    for (const line of totals.lines) {
      await client.query(
        `insert into pharmacy.order_items (order_id, product_id, medicine_id, name, price, qty, line_total)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [id, line.product.id, line.product.medicine_id, line.product.name_ar, line.product.price, line.qty, line.lineTotal],
      );
    }

    await client.query('commit');
    return json({ order: { id, no, status: 'whatsapp', subtotal: totals.subtotal, delivery_fee: totals.fee, total: round2(totals.total) } }, 201);
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    const code = (error as { code?: string }).code;
    if (code === '23505' && ref) {
      const existing = await one<ExistingOrder>('select id, no from pharmacy.orders where client_ref = $1', [ref]);
      if (existing) return json({ order: { id: existing.id, no: existing.no, status: 'whatsapp' } });
    }
    throw error;
  } finally {
    client.release();
  }
}
