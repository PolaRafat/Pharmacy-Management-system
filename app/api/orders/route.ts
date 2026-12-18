import { body, fail, json } from '@/lib/http';
import { one, pool, query } from '@/lib/db';
import { DELIVERY, parseCart, priceCart, round2 } from '@/lib/orders';
import { DEMO_ADDRESS, DEMO_NAME_EN, maskPhone } from '@/lib/phone';
import { currentCustomer } from '@/lib/session';
import type { OrderItemRow, OrderRow, Product } from '@/lib/types';

interface OrderBody extends Record<string, unknown> {
  items: { id: string; qty: number }[];
  payment: string;
  address: { line1: string; area?: string; city?: string; phone?: string };
  note?: string;
}

export async function GET(request: Request): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return fail('unauthorized', 401);

  const id = new URL(request.url).searchParams.get('id');
  if (id) {
    const order = await one<OrderRow>('select * from pharmacy.orders where id = $1 and customer_id = $2', [id, customer.id]);
    if (!order) return fail('not_found', 404);
    const items = await query<OrderItemRow>(
      'select order_id, medicine_id, name, price::float as price, qty, line_total::float as line_total from pharmacy.order_items where order_id = $1 order by id',
      [id],
    );
    return json({ order: { ...order, items } });
  }

  const orders = await query<OrderRow>(
    `select o.*, o.total::float as total, (select count(*) from pharmacy.order_items i where i.order_id = o.id)::int as lines
       from pharmacy.orders o
      where o.customer_id = $1
      order by o.created_at desc
      limit 50`,
    [customer.id],
  );
  return json({ orders });
}

export async function POST(request: Request): Promise<Response> {
  const customer = await currentCustomer();
  if (!customer) return fail('unauthorized', 401);

  const input = await body<OrderBody>(request);
  const cart = parseCart(input.items);
  if (!cart) return fail('bad_cart');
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

  const address = input.address;
  if (!address || !String(address.line1 ?? '').trim()) return fail('address_required');

  const payment = input.payment === 'wallet' ? 'wallet' : 'cod';
  const client = await pool().connect();
  try {
    await client.query('begin');
    const seqRow = await client.query<{ n: string }>("select nextval('pharmacy.order_no_seq')::text as n");
    const seq = seqRow.rows[0]?.n ?? '0';
    const id = `ord${seq}`;
    const no = `ORD-${seq}`;

    /* Nothing a visitor typed is kept: a masked phone, the fixed placeholder
       address and no free-text note reach the database. */
    await client.query(
      `insert into pharmacy.orders
         (id, no, customer_id, customer_name, phone, address_line, address_area, address_city,
          note, subtotal, delivery_fee, total, payment, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'new')`,
      [
        id,
        no,
        customer.id,
        DEMO_NAME_EN,
        maskPhone(customer.phone ?? ''),
        DEMO_ADDRESS,
        null,
        'أسيوط',
        null,
        totals.subtotal,
        totals.fee,
        round2(totals.total),
        payment,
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
    return json(
      {
        order: {
          id,
          no,
          subtotal: totals.subtotal,
          delivery_fee: totals.fee,
          total: round2(totals.total),
          payment,
          status: 'new',
        },
      },
      201,
    );
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
