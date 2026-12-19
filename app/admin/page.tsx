import Link from 'next/link';
import type { Metadata } from 'next';
import { LoginForm, LogoutButton, OrderActions, PointOfSale, PurchaseForm, ReceivePurchase, SignInDetails, StockEditor, type StockRecord } from '@/components/admin/Actions';
import { InventoryPanel } from '@/components/admin/Inventory';
import { listOrders } from '@/lib/admin-orders';
import { one, query } from '@/lib/db';
import { maskPhone, DEMO_ADDRESS } from '@/lib/phone';
import { can, type StaffUser } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'لوحة إدارة الصيدلية', robots: { index: false, follow: false } };
const views = { dashboard: 'نظرة عامة', orders: 'الطلبات', inventory: 'المخزون', pos: 'نقطة البيع', customers: 'العملاء', suppliers: 'الموردين', purchases: 'المشتريات', sales: 'المبيعات', reports: 'التقارير', staff: 'الموظفين', settings: 'الإعدادات', account: 'بيانات الدخول' } as const;
type View = keyof typeof views;
const states: Record<string, string> = { new: 'جديد', preparing: 'بيتجهّز', out: 'مع المندوب', delivered: 'اتسلّم', cancelled: 'اتلغى', cod: 'كاش', wallet: 'محفظة', Paid: 'مدفوعة', Unpaid: 'غير مدفوعة (آجل)', Refunded: 'مرتجعة', Pending: 'قيد الانتظار', 'Partially received': 'استلام جزئي', Received: 'اتستلم' };
const receivable = new Set(['Pending', 'Partially received']);
const demoCustomerName = (value: string) => /^(Customer|عميل)\s*[0-9٠-٩]{1,3}$/i.test(value) ? value : 'عميل تجريبي';
const money = (amount: number) => `${amount.toLocaleString('en-EG')} ج.م`;

function Table({ columns, rows }: { columns: string[]; rows: React.ReactNode[][] }) {
  if (!rows.length) return <p className="card p-6 text-sm text-black/60">مفيش بيانات في القسم ده لسه.</p>;
  return <div className="card overflow-x-auto"><table className="w-full text-right text-sm">
    <thead className="border-b bg-brand-50"><tr>{columns.map((col) => <th scope="col" className="whitespace-nowrap px-4 py-3" key={col}>{col}</th>)}</tr></thead>
    <tbody className="divide-y">{rows.map((row, idx) => <tr key={idx}>{row.map((cell, c) => <td key={c} className="px-4 py-3 align-top">{cell}</td>)}</tr>)}</tbody>
  </table></div>;
}

async function AdminView({ view, staff, customerId }: { view: View; staff: StaffUser; customerId?: string }) {
  const writable = can(staff, 'sale.create');
  const prices = can(staff, 'medicine.price');
  const inventoryQuery = `select id, name, qty, min, buy::float, sell::float, expiry::text
    from pharmacy.medicines where active order by name limit 300`;
  if (view === 'pos') {
    if (!writable) return <p className="card p-4">الحساب ده مش مسموح له يسجّل فواتير.</p>;
    const [inventory, settings] = await Promise.all([
      query<StockRecord>(inventoryQuery),
      one<{ tax: number }>("select coalesce((value->>'taxRate')::float,14) as tax from pharmacy.settings where key='pharmacy'"),
    ]);
    return <PointOfSale inventory={inventory.map((row) => ({ id: row.id, name: row.name, qty: row.qty, min: row.min, buy: 0, sell: row.sell }))} tax={settings?.tax ?? 14} />;
  }
  if (view === 'staff') {
    if (!can(staff, 'staff.manage')) return <p className="card p-4">القائمة دي لصاحب الحساب الإداري.</p>;
    const people = await query<{name:string;role:string;active:boolean}>('select name, role, active from pharmacy.users order by role, id');
    return <Table columns={['الموظف','الصلاحية','الحالة']} rows={people.map((person) => [person.name,person.role,person.active ? 'نشط' : 'موقوف'])} />;
  }
  if (view === 'account') return staff.role === 'Owner' ? <SignInDetails key={staff.email} email={staff.email} /> : <p className="card p-4">تغيير بيانات الدخول مش متاح للحساب التجريبي المشترك.</p>;
  if (view === 'settings') {
    const settings = await one<{ tax: number; currency: string }>("select coalesce((value->>'taxRate')::float,14) as tax, coalesce(value->>'currency','EGP') as currency from pharmacy.settings where key='pharmacy'");
    return <Table columns={['الإعداد','القيمة']} rows={[[ 'العملة', settings?.currency ?? 'EGP' ],[ 'الضريبة', `${settings?.tax ?? 14}%` ],[ 'وضع التشغيل', 'نموذج تجريبي' ]]} />;
  }
  if (view === 'orders') {
    const orders = await listOrders();
    return <Table columns={['الطلب','العميل','العنوان','الدفع','الإجمالي','الحالة', ...(writable ? ['الإجراء'] : [])]} rows={orders.map((o) => [
      <bdi dir="ltr">{o.no}</bdi>, <div>{o.customer_name ?? 'عميل تجريبي'}<div><bdi dir="ltr">{maskPhone(o.phone ?? '')}</bdi></div></div>,
      DEMO_ADDRESS, states[o.payment] ?? o.payment, money(o.total), <span className="whitespace-nowrap rounded-full bg-brand-50 px-2 py-1 text-xs">{states[o.status]}</span>,
      ...(writable ? [<OrderActions id={o.id} status={o.status} />] : []),
    ])} />;
  }
  if (view === 'inventory') {
    const rows = await query<StockRecord & {expiry:string | null}>(inventoryQuery);
    const edit = can(staff, 'medicine.update');
    return <div className="space-y-4">{can(staff, 'medicine.create') && <StockEditor prices={prices} />}
      <Table columns={['الصنف','المخزون','الحد الأدنى','السعر','الصلاحية', ...(edit ? ['الإجراء'] : [])]}
        rows={rows.map((row) => [row.name,row.qty,row.min,money(row.sell),row.expiry ?? 'غير محدد', ...(edit ? [<StockEditor prices={prices} record={{...row,buy:prices ? row.buy : 0}} />] : [])])} />
      <InventoryPanel adjust={edit} items={rows.map((row) => ({ id: row.id, name: row.name, qty: row.qty }))} />
    </div>;
  }
  if (view === 'customers') {
    const rows = await query<{id:string; name:string; phone:string | null; orders:number; total:number; last:string | null}>(`select c.id,c.name,c.phone, count(t.customer_id)::int as orders, coalesce(sum(t.total),0)::float as total,
      (max(t.created_at) at time zone 'Africa/Cairo')::date::text as last
      from pharmacy.customers c left join (select customer_id,total,created_at from pharmacy.orders where status <> 'cancelled'
        union all select customer_id,total,created_at from pharmacy.invoices) t on t.customer_id = c.id
      where ($1::text is null or c.id=$1) group by c.id order by c.name limit 300`, [customerId ?? null]);
    if (customerId) {
      const customer = rows[0];
      if (!customer) return <p className="card p-4">العميل مش موجود.</p>;
      const history = await query<{no:string;day:string;total:number;status:string;kind:string}>(`select no, (created_at at time zone 'Africa/Cairo')::date::text as day, total::float, status,kind from
        (select no,total,created_at,status,'site' as kind from pharmacy.orders where customer_id=$1
         union all select no,total,created_at,status,'pos' from pharmacy.invoices where customer_id=$1) t order by created_at desc limit 100`, [customer.id]);
      return <div className="space-y-4"><Link href="/admin?view=customers" className="btn-ghost">رجوع للعملاء</Link>
        <div className="card p-5"><h3 className="font-bold">{demoCustomerName(customer.name)}</h3>
          {customer.phone && <p className="text-sm"><bdi dir="ltr">{maskPhone(customer.phone)}</bdi></p>}
          <p className="mt-2 text-sm">{customer.orders ? `${customer.orders} طلب أو فاتورة · ${money(customer.total)}` : 'لسه مفيش طلبات مكتملة أو فواتير.'}</p>
          <p className="text-sm">آخر نشاط: {customer.last ?? 'لسه مفيش نشاط'}</p>
        </div><Table columns={['الرقم','المصدر','التاريخ','الحالة','الإجمالي']}
          rows={history.map((record) => [record.no,record.kind === 'site' ? 'المتجر' : 'نقطة البيع',record.day,states[record.status] ?? record.status,money(record.total)])} /></div>;
    }
    return <Table columns={['العميل','الموبايل المقنّع','الطلبات والفواتير','الإجمالي','آخر نشاط']} rows={rows.map((row) => [
      <Link className="font-semibold text-brand-800 underline" href={`/admin?view=customers&customer=${encodeURIComponent(row.id)}`}>{demoCustomerName(row.name)}</Link>,
      row.phone ? <bdi dir="ltr">{maskPhone(row.phone)}</bdi> : 'مش متاح',row.orders || 'لسه مفيش طلبات',row.orders ? money(row.total) : 'لسه مفيش طلبات',row.last ?? 'لسه مفيش نشاط'])} />;
  }
  if (view === 'purchases') {
    const edit = can(staff, 'medicine.create');
    const [rows, suppliers, items] = await Promise.all([
      query<{id:string; no:string; supplier:string | null; day:string; expected:string | null; status:string; total:number; paid:number}>(
        `select p.id, p.no, s.name as supplier, p.created_at::text as day, p.expected::text, p.status, p.total::float, p.paid::float
          from pharmacy.purchases p left join pharmacy.suppliers s on s.id=p.supplier_id order by p.created_at desc limit 100`),
      edit ? query<{id:string; name:string}>('select id,name from pharmacy.suppliers order by name') : [],
      edit ? query<{id:string; name:string}>('select id,name from pharmacy.medicines where active order by name') : [],
    ]);
    return <div className="space-y-4">{edit && <PurchaseForm suppliers={suppliers} items={items} />}
      <Table columns={['طلب الشراء','المورد','التاريخ','متوقع','الحالة','الإجمالي','المدفوع', ...(edit ? ['الإجراء'] : [])]}
        rows={rows.map((row) => [row.no,row.supplier ?? 'مش محدد',row.day,row.expected ?? 'مش محدد',states[row.status] ?? row.status,money(row.total),money(row.paid),
          ...(edit ? [receivable.has(row.status) ? <ReceivePurchase id={row.id} /> : <span className="text-xs text-black/60">—</span>] : [])])} /></div>;
  }
  if (view === 'suppliers') {
    const rows = await query<{name:string; terms:string | null; balance:number; last_order:string | null}>('select name, terms, balance::float, last_order::text from pharmacy.suppliers order by name limit 300');
    return <Table columns={['المورد','الشروط','الرصيد','آخر طلب']} rows={rows.map((row) => [row.name,row.terms ?? 'مش محدد',money(row.balance),row.last_order ?? 'لسه مفيش طلبات'])} />;
  }
  if (view === 'sales') {
    const rows = await query<{no:string; total:number; payment:string; status:string; day:string}>("select no, total::float, payment, status, (created_at at time zone 'Africa/Cairo')::date::text as day from pharmacy.invoices order by created_at desc limit 100");
    return <Table columns={['الفاتورة','التاريخ','الإجمالي','الدفع','الحالة']} rows={rows.map((row) => [row.no,row.day,money(row.total),states[row.payment] ?? row.payment,states[row.status] ?? row.status])} />;
  }
  const [kpis, activity] = await Promise.all([
    one<{new_orders:number; accepted:number; stock:number; low:number; sales:number}>(`select
      (select count(*)::int from pharmacy.orders where status = 'new') as new_orders,
      (select count(*)::int from pharmacy.orders where status in ('preparing','out','delivered')) as accepted,
      (select coalesce(sum(qty),0)::int from pharmacy.medicines where active) as stock,
      (select count(*)::int from pharmacy.medicines where active and qty <= min) as low,
      (select coalesce(sum(total),0)::float from pharmacy.invoices) as sales`),
    query<{text_ar:string; day:string}>("select text_ar, (created_at at time zone 'Africa/Cairo')::date::text as day from pharmacy.activity where kind = 'order' order by created_at desc limit 8"),
  ]);
  const stats = kpis ? [['طلبات جديدة', kpis.new_orders], ['طلبات مقبولة', kpis.accepted], ['وحدات المخزون', kpis.stock], ['أصناف محتاجة مخزون', kpis.low], ['إجمالي فواتير نقطة البيع', money(kpis.sales)]] as const : [];
  return <div className="space-y-6"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
    {stats.map(([label, value]) => <div className="card p-4" key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-2 block text-xl">{value}</strong></div>)}
  </div><h2 className="font-bold">آخر تحديثات الطلبات</h2><Table columns={['التحديث','التاريخ']} rows={activity.map((row) => [row.text_ar,row.day])} /></div>;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ view?: string; customer?: string }> }) {
  const { view: raw, customer } = await searchParams;
  const view = (Object.keys(views).find((value) => value === raw) ?? 'dashboard') as View;
  const staff = await currentStaff();
  if (!staff) return <main className="mx-auto flex min-h-screen max-w-lg items-center px-4 py-8">
    <div className="card w-full space-y-5 p-7"><div className="flex justify-between"><span className="rounded-full bg-brand-50 px-3 py-1 text-xs text-brand-900">بيانات تجريبية</span><Link className="text-sm underline" href="/">الرجوع للمتجر</Link></div>
    <h1 className="text-2xl font-bold">دخول لوحة إدارة الصيدلية</h1><p className="text-sm text-black/60">استخدم حساب الموظف المصرّح به.</p><LoginForm /></div>
  </main>;
  return <main className="mx-auto max-w-7xl px-4 py-8">
    <header className="rounded-2xl bg-ink p-6 text-white"><div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-xs text-brand-200">بيانات تجريبية · {staff.role}</p><h1 className="mt-1 text-2xl font-bold">لوحة إدارة الصيدلية</h1></div>
      <div className="flex items-center gap-3"><Link href="/" className="text-sm underline">المتجر</Link><LogoutButton /></div>
    </div></header>
    <nav className="my-5 flex flex-wrap gap-2" aria-label="أقسام الإدارة">
      {(Object.keys(views) as View[]).map((key) => <Link href={`/admin?view=${key}`} aria-current={key === view ? 'page' : undefined} className={key === view ? 'btn-primary' : 'btn-ghost'} key={key}>{views[key]}</Link>)}
    </nav>
    <h2 className="mb-4 text-xl font-bold">{views[view]}</h2>
    <AdminView view={view} staff={staff} customerId={typeof customer === 'string' ? customer : undefined} />
  </main>;
}
