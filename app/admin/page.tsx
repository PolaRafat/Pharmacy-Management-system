import Link from 'next/link';
import type { Metadata } from 'next';
import { Shell } from '@/components/admin/ui/Shell';
import { PageHeader } from '@/components/admin/ui/PageHeader';
import { Stat } from '@/components/admin/ui/Stat';
import { Table } from '@/components/admin/ui/Table';
import { Badge } from '@/components/admin/ui/Badge';
import { Alert } from '@/components/admin/ui/Alert';
import { Pager } from '@/components/admin/ui/Pager';
import { money } from '@/lib/format';
import { todayInCairo } from '@/lib/inventory-rules';
import { IconAlert, IconBox, IconCalendar, IconCart, IconReceipt, IconWallet } from '@/components/admin/ui/icons';
import { LoginForm, LogoutButton, OrderActions, PointOfSale, PurchaseForm, ReceivePurchase, SignInDetails, StockEditor, type StockRecord } from '@/components/admin/Actions';
import { AdjustStock, InventoryPanel } from '@/components/admin/Inventory';
import { CreateReturn, QuarantineDecision, REASON_LABELS, RefundActions, RefundForm } from '@/components/admin/Returns';
import { PurchaseReturnForm, SupplierPaymentForm } from '@/components/admin/Suppliers';
import { ReceiveDelivery } from '@/components/admin/Receiving';
import { AddStaff, StaffActions } from '@/components/admin/Staff';
import { inventoryReport, parseReportQuery, profitReport, salesReport } from '@/lib/reports';
import { listStaff } from '@/lib/staff';
import { supplierReview } from '@/lib/suppliers';
import { getReturn, invoiceForReturn, listRefunds, listReturns } from '@/lib/returns';
import { getPurchaseReturn, listLedger, listPayments, listPurchaseReturns, outstandingPurchases, purchaseForReturn, supplierSummary } from '@/lib/suppliers';
import { listReceipts } from '@/lib/receiving';
import { PURCHASE_RETURN_REASONS, SALES_RETURN_REASONS } from '@/lib/returns-rules';
import { MOVEMENT_LABELS } from '@/lib/labels';
import { WriteOffBatch } from '@/components/admin/Batches';
import { listOrders } from '@/lib/admin-orders';
import { expirySummary, getBatch, listBatches, type BatchListFilters } from '@/lib/batches';
import { listMovements } from '@/lib/inventory';
import { one, query } from '@/lib/db';
import { maskPhone, DEMO_ADDRESS } from '@/lib/phone';
import { can, type StaffUser } from '@/lib/roles';
import { currentStaff } from '@/lib/session';

export const metadata: Metadata = { title: 'لوحة إدارة الصيدلية', robots: { index: false, follow: false } };
const views = { dashboard: 'نظرة عامة', orders: 'الطلبات', inventory: 'المخزون', batches: 'الدفعات', expiry: 'الصلاحية', pos: 'نقطة البيع', customers: 'العملاء', suppliers: 'الموردين', 'supplier-review': 'مراجعة أرصدة الموردين', purchases: 'المشتريات', 'supplier-returns': 'مرتجعات الموردين', returns: 'المرتجعات', refunds: 'الاستردادات', reconcile: 'المطابقة', sales: 'المبيعات', reports: 'التقارير', staff: 'الموظفين', settings: 'الإعدادات', account: 'بيانات الدخول' } as const;
type View = keyof typeof views;
const LEDGER_LABELS: Record<string, string> = {
  OPENING: 'رصيد افتتاحي',
  PURCHASE_RECEIVED: 'مشتريات مستلمة',
  SUPPLIER_PAYMENT: 'دفعة للمورد',
  PURCHASE_RETURN: 'مرتجع للمورد',
  ADJUSTMENT: 'تسوية',
};
const refundStates: Record<string, string> = { Pending: 'معلّق', Completed: 'تم', Failed: 'فشل', Cancelled: 'ملغي' };
const dispositionStates: Record<string, string> = { resellable: 'رجع للمخزون', damaged: 'تالف', expired: 'منتهي', quarantined: 'حجر' };
const states: Record<string, string> = { new: 'جديد', whatsapp: 'طلب واتساب', preparing: 'بيتجهّز', out: 'مع المندوب', delivered: 'اتسلّم', cancelled: 'اتلغى', cod: 'كاش', wallet: 'محفظة', Paid: 'مدفوعة', Unpaid: 'غير مدفوعة (آجل)', Refunded: 'مرتجعة', Pending: 'قيد الانتظار', 'Partially received': 'استلام جزئي', Received: 'اتستلم' };
const receivable = new Set(['Pending', 'Partially received']);
const demoCustomerName = (value: string) => /^(Customer|عميل)\s*[0-9٠-٩]{1,3}$/i.test(value) ? value : 'عميل تجريبي';
const TODAY = "(now() at time zone 'Africa/Cairo')::date";

const expiryLabel = (days: number | null): string => {
  if (days === null) return 'غير محدد';
  if (days < 0) return `منتهية منذ ${Math.abs(days)} يوم`;
  if (days === 0) return 'تنتهي النهارده';
  return `باقي ${days} يوم`;
};

interface InventoryRow extends StockRecord {
  expiry: string | null;
  sellable: number;
  nearest_expiry: string | null;
  open_batches: number;
}

const inventorySql = `select m.id, m.name, m.qty, m.min, m.buy::float, m.sell::float, m.expiry::text as expiry,
    coalesce(sum(b.available_quantity) filter (where b.status = 'Active' and (b.expiry_date is null or b.expiry_date >= ${TODAY})), 0)::int as sellable,
    min(b.expiry_date) filter (where b.available_quantity > 0 and b.status = 'Active')::text as nearest_expiry,
    count(b.id) filter (where b.available_quantity > 0)::int as open_batches
  from pharmacy.medicines m left join pharmacy.medicine_batches b on b.medicine_id = m.id
 where m.active group by m.id order by m.name limit 300`;

async function AdminView({ view, staff, customerId, params }: {
  view: View;
  staff: StaffUser;
  customerId?: string;
  params: Record<string, string | undefined>;
}) {
  const writable = can(staff, 'sale.create');
  const prices = can(staff, 'medicine.price');
  if (view === 'pos') {
    if (!writable) return <p className="card p-4">الحساب ده مش مسموح له يسجّل فواتير.</p>;
    const [inventory, settings] = await Promise.all([
      query<{ id: string; name: string; qty: number; min: number; sell: number; sellable: number }>(
        `select m.id, m.name, m.qty, m.min, m.sell::float as sell,
                coalesce(sum(b.available_quantity) filter (where b.status = 'Active' and (b.expiry_date is null or b.expiry_date >= ${TODAY})), 0)::int as sellable
           from pharmacy.medicines m left join pharmacy.medicine_batches b on b.medicine_id = m.id
          where m.active group by m.id order by m.name limit 300`),
      one<{ tax: number; name: string; phone: string; address: string; license: string }>(
        `select coalesce((value->>'taxRate')::float,14) as tax, value->>'name' as name, value->>'phone' as phone,
                value->>'address' as address, value->>'license' as license
           from pharmacy.settings where key='pharmacy'`),
    ]);
    return <PointOfSale
      inventory={inventory.map((row) => ({ id: row.id, name: row.name, qty: row.sellable, min: row.min, buy: 0, sell: row.sell }))}
      tax={settings?.tax ?? 14}
      staffName={staff.name}
      pharmacy={{ name: settings?.name ?? 'Pharmacy', phone: settings?.phone ?? '', address: settings?.address ?? '', license: settings?.license ?? '' }}
    />;
  }
  if (view === 'staff') {
    if (!can(staff, 'staff.manage')) return <p className="card p-4">إدارة الموظفين متاحة لصاحب الحساب الإداري فقط.</p>;
    const people = await listStaff();
    const roleLabel: Record<string, string> = { Owner: 'صاحب الحساب', Pharmacist: 'صيدلي', Cashier: 'كاشير', Inventory: 'مخازن' };
    return <div className="space-y-4">
      <AddStaff />
      <Table columns={['الموظف', 'الإيميل', 'الصلاحية', 'الحالة', 'نشاطه', 'آخر نشاط', '']}
        rows={people.map((person) => [
          <div key="n"><strong>{person.name}</strong>{person.nameAr ? <span className="block text-xs text-black/60">{person.nameAr}</span> : null}</div>,
          <bdi dir="ltr">{person.email}</bdi>,
          roleLabel[person.role] ?? person.role,
          person.active ? <span className="rounded-full bg-brand-50 px-2 py-1 text-xs">نشط</span> : <span className="text-xs text-red-700">موقوف</span>,
          <span className="text-xs text-black/60">{person.sales} فاتورة · {person.movements} حركة مخزون · {person.returns} مرتجع · {person.receipts} استلام · {person.refunds} استرداد</span>,
          person.lastSeen ? person.lastSeen.slice(0, 10) : 'لسه مفيش نشاط',
          <StaffActions key="a" self={person.id === staff.id} record={{ id: person.id, name: person.name, nameAr: person.nameAr, email: person.email, role: person.role, active: person.active }} />,
        ])} />
      <p className="text-xs text-black/60">كلمات المرور بتتخزن مشفّرة ومش بتظهر لأي حد. آخر حساب صاحب صلاحية نشط ما ينفعش يتوقف، ومحدش يقدر يغيّر صلاحيته بنفسه. النشاط بيتجمع من الفواتير وحركات المخزون والمرتجعات والاستلامات والاستردادات المسجّلة باسم الموظف.</p>
    </div>;
  }
  if (view === 'account') return staff.role === 'Owner' ? <SignInDetails key={staff.email} email={staff.email} /> : <p className="card p-4">تغيير بيانات الدخول مش متاح للحساب التجريبي المشترك.</p>;
  if (view === 'settings') {
    const settings = await one<{ tax: number; currency: string }>("select coalesce((value->>'taxRate')::float,14) as tax, coalesce(value->>'currency','EGP') as currency from pharmacy.settings where key='pharmacy'");
    return <Table columns={['الإعداد','القيمة']} rows={[[ 'العملة', settings?.currency ?? 'EGP' ],[ 'الضريبة', `${settings?.tax ?? 14}%` ],[ 'وضع التشغيل', 'نموذج تجريبي' ]]} />;
  }
  if (view === 'orders') {
    const orders = await listOrders();
    return <Table columns={['الطلب','العميل','العنوان','موعد التسليم','الدفع','الإجمالي','الحالة', ...(writable ? ['الإجراء'] : [])]} rows={orders.map((o) => [
      <bdi dir="ltr">{o.no}</bdi>, <div>{o.customer_name ?? 'عميل تجريبي'}<div><bdi dir="ltr">{maskPhone(o.phone ?? '')}</bdi></div></div>,
      DEMO_ADDRESS, o.delivery_slot ? <bdi dir="ltr" className="num whitespace-nowrap text-xs">{o.delivery_slot}</bdi> : <span className="text-xs text-black/35">تلقائي</span>,
      states[o.payment] ?? o.payment, money(o.total), <span className="whitespace-nowrap rounded-full bg-brand-50 px-2 py-1 text-xs">{states[o.status]}</span>,
      ...(writable ? [<OrderActions id={o.id} status={o.status} />] : []),
    ])} />;
  }
  if (view === 'inventory') {
    const rows = await query<InventoryRow>(inventorySql);
    const edit = can(staff, 'medicine.update');
    return <div className="space-y-4">
      <div className="flex flex-wrap gap-2 text-sm">
        <Link className="btn-secondary btn-sm" href="/admin?view=batches">الدفعات</Link>
        <Link className="btn-secondary btn-sm" href="/admin?view=expiry">الصلاحية</Link>
      </div>
      {can(staff, 'medicine.create') && <StockEditor prices={prices} />}
      <Table columns={['الصنف','المخزون','صالح للبيع','أقرب صلاحية','الحد الأدنى','السعر','الدفعات', ...(edit ? ['الإجراء'] : [])]}
        rows={rows.map((row) => [row.name,row.qty,
          <span className={row.sellable < row.qty ? 'font-bold text-amber-700' : ''}>{row.sellable}</span>,
          row.nearest_expiry ?? 'غير محدد',row.min,money(row.sell),row.open_batches,
          ...(edit ? [<StockEditor prices={prices} record={{...row,buy:prices ? row.buy : 0}} />] : [])])} />
      <InventoryPanel adjust={edit} items={rows.map((row) => ({ id: row.id, name: row.name, qty: row.qty }))} />
    </div>;
  }
  if (view === 'batches') {
    const batchId = params.batch;
    if (batchId) {
      const batch = await getBatch(batchId);
      if (!batch) return <p className="card p-4">الدفعة مش موجودة.</p>;
      const movements = await listMovements({ batchId, page: 1, pageSize: 50 });
      const canWrite = can(staff, 'stock.writeoff');
      return <div className="space-y-4">
        <Link href="/admin?view=batches" className="btn-ghost">رجوع للدفعات</Link>
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['الصنف', batch.medicineName], ['رقم الدفعة', <bdi dir="ltr">{batch.batchNumber}</bdi>],
            ['الصلاحية', batch.expiryDate ?? 'غير محدد'], ['المتبقي', batch.availableQuantity],
            ['الكمية الأصلية', batch.initialQuantity], ['سعر الشراء', money(batch.unitCost)],
            ['المورد', batch.supplierName ?? 'مش محدد'], ['طلب الشراء', batch.purchaseNo ?? 'مش محدد'],
            ['تاريخ التصنيع', batch.manufactureDate ?? 'غير محدد'], ['الحالة', batch.status === 'Active' ? 'متاحة' : batch.status === 'Depleted' ? 'خلصت' : 'مسحوبة'],
            ['أيام متبقية', expiryLabel(batch.daysLeft)], ['أُنشئت', batch.createdAt.slice(0, 10)],
          ].map(([label, value]) => <div key={String(label)}><p className="text-xs text-black/60">{label}</p><strong className="mt-1 block">{value}</strong></div>)}
        </div>
        {canWrite && batch.availableQuantity > 0 && <WriteOffBatch batchId={batch.id} available={batch.availableQuantity} />}
        <h3 className="font-bold">حركة الدفعة</h3>
        <Table columns={['الحركة','التغيير','قبل','بعد','المرجع','الموظف','التاريخ']}
          rows={movements.movements.map((row) => [MOVEMENT_LABELS[row.type] ?? row.type,
            <span className={row.qtyChange > 0 ? 'font-bold text-green-700' : 'font-bold text-red-700'} dir="ltr">{row.qtyChange > 0 ? `+${row.qtyChange}` : row.qtyChange}</span>,
            row.qtyBefore,row.qtyAfter,
            row.referenceType ? <span className="text-xs"><bdi dir="ltr">{row.referenceId}</bdi></span> : (row.reason ?? '—'),
            row.staffName ?? '—', row.createdAt.slice(0, 16).replace('T', ' ')])} />
      </div>;
    }
    const page = Math.max(1, Number(params.page ?? 1) || 1);
    const filters: BatchListFilters = {
      page, pageSize: 20,
      search: params.q || undefined,
      expiry: (['expired','d30','d60','d90','valid','unknown'] as const).find((value) => value === params.expiry),
      supplierId: params.supplier || undefined,
      sort: (['expiry','medicine','recent'] as const).find((value) => value === params.sort) ?? 'expiry',
    };
    const [result, suppliers, summary] = await Promise.all([
      listBatches(filters),
      query<{ id: string; name: string }>('select id, name from pharmacy.suppliers order by name'),
      expirySummary(),
    ]);
    return <div className="space-y-4">
      <form method="get" action="/admin" className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <input type="hidden" name="view" value="batches" />
        <label><span className="label">بحث</span><input className="input" name="q" defaultValue={filters.search ?? ''} placeholder="اسم الصنف أو رقم الدفعة" /></label>
        <label><span className="label">الصلاحية</span><select className="input" name="expiry" defaultValue={filters.expiry ?? ''}>
          <option value="">الكل</option><option value="expired">منتهية</option><option value="d30">خلال ٣٠ يوم</option>
          <option value="d60">خلال ٦٠ يوم</option><option value="d90">خلال ٩٠ يوم</option><option value="valid">سارية</option><option value="unknown">بدون صلاحية</option>
        </select></label>
        <label><span className="label">المورد</span><select className="input" name="supplier" defaultValue={filters.supplierId ?? ''}>
          <option value="">الكل</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
        </select></label>
        <label><span className="label">الترتيب</span><select className="input" name="sort" defaultValue={filters.sort ?? 'expiry'}>
          <option value="expiry">أقرب صلاحية</option><option value="medicine">اسم الصنف</option><option value="recent">الأحدث</option>
        </select></label>
        <div className="flex items-end"><button className="btn-primary w-full">اعرض</button></div>
      </form>
      <p className="text-sm text-black/60">{summary.totalUnits} وحدة في {result.total} دفعة · قيمة المخزون {money(summary.totalValue)}</p>
      <Table columns={['الصنف','رقم الدفعة','الصلاحية','المتبقي','سعر الشراء','المورد','طلب الشراء','الحالة','']}
        rows={result.batches.map((batch) => [batch.medicineName, <bdi dir="ltr">{batch.batchNumber}</bdi>,
          <span className={batch.daysLeft !== null && batch.daysLeft < 0 ? 'font-bold text-red-700' : batch.daysLeft !== null && batch.daysLeft <= 30 ? 'font-bold text-amber-700' : ''}>
            {batch.expiryDate ?? 'غير محدد'}
          </span>,
          batch.availableQuantity, money(batch.unitCost), batch.supplierName ?? '—', batch.purchaseNo ?? '—',
          batch.status === 'Active' ? <Badge tone="success">متاحة</Badge>
            : batch.status === 'Depleted' ? <Badge tone="neutral">خلصت</Badge> : <Badge tone="warning">مسحوبة</Badge>,
          <Link className="text-brand-800 underline" href={`/admin?view=batches&batch=${encodeURIComponent(batch.id)}`}>تفاصيل</Link>])} />
      <Pager page={result.pages ? page : 1} pages={result.pages} params={{ view: 'batches', q: filters.search, expiry: filters.expiry, supplier: filters.supplierId, sort: filters.sort }} />
    </div>;
  }
  if (view === 'expiry') {
    const period = params.expiry === 'd30' ? 'd30' : params.expiry === 'd60' ? 'd60' : 'd90';
    const [summary, expired, soon] = await Promise.all([
      expirySummary(),
      listBatches({ expiry: 'expired', page: 1, pageSize: 50, sort: 'expiry' }),
      listBatches({ expiry: period, page: 1, pageSize: 50, sort: 'expiry' }),
    ]);
    const cards: [string, string | number][] = [
      ['دفعات منتهية', summary.expiredBatches],
      ['وحدات منتهية', summary.expiredUnits],
      ['قيمة المنتهي', money(summary.expiredValue)],
      ['خلال ٣٠ يوم', summary.d30Batches],
      ['خلال ٦٠ يوم', summary.d60Batches],
      ['قيمة المعرّضة للخطر (٩٠ يوم)', money(summary.d90Value)],
    ];
    return <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
        {cards.map(([label, value]) => <div className="card p-4" key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-2 block text-lg">{value}</strong></div>)}
      </div>
      <section className="space-y-2">
        <h3 className="font-bold text-red-800">دفعات منتهية الصلاحية</h3>
        <Table columns={['الصنف','رقم الدفعة','الصلاحية','المتبقي','المورد','طلب الشراء','']}
          rows={expired.batches.map((batch) => [batch.medicineName, <bdi dir="ltr">{batch.batchNumber}</bdi>, batch.expiryDate ?? '—',
            batch.availableQuantity, batch.supplierName ?? '—', batch.purchaseNo ?? '—',
            <Link className="text-brand-800 underline" href={`/admin?view=batches&batch=${encodeURIComponent(batch.id)}`}>تفاصيل</Link>])} />
      </section>
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">قريبة من الانتهاء</h3>
          <div className="flex gap-2 text-sm">
            {([['d30','٣٠ يوم'],['d60','٦٠ يوم'],['d90','٩٠ يوم']] as const).map(([value, label]) =>
              <Link key={value} className={period === value ? 'btn-primary' : 'btn-ghost'} href={`/admin?view=expiry&expiry=${value}`}>{label}</Link>)}
          </div>
        </div>
        <Table columns={['الصنف','رقم الدفعة','الصلاحية','المتبقي','المورد','']}
          rows={soon.batches.map((batch) => [batch.medicineName, <bdi dir="ltr">{batch.batchNumber}</bdi>,
            <span>{batch.expiryDate ?? '—'}<span className="block text-xs text-black/60">{expiryLabel(batch.daysLeft)}</span></span>,
            batch.availableQuantity, batch.supplierName ?? '—',
            <Link className="text-brand-800 underline" href={`/admin?view=batches&batch=${encodeURIComponent(batch.id)}`}>تفاصيل</Link>])} />
      </section>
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
  if (view === 'returns') {
    const createAllowed = can(staff, 'return.create');
    const refundAllowed = can(staff, 'refund.create');
    const detailId = params.return;
    if (detailId) {
      const record = await getReturn(detailId);
      if (!record) return <p className="card p-4">المرتجع مش موجود.</p>;
      const invoice = await invoiceForReturn(record.return.invoiceId);
      const committed = record.refunds
        .filter((refund) => refund.status === 'Completed' || refund.status === 'Pending')
        .reduce((sum, refund) => sum + refund.amount, 0);
      const leftOnReturn = Math.max(0, Math.round((record.return.total - committed) * 100) / 100);
      const maxRefund = invoice ? Math.min(leftOnReturn, invoice.refundable) : leftOnReturn;
      return <div className="space-y-4">
        <Link href="/admin?view=returns" className="btn-ghost">رجوع للمرتجعات</Link>
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {([
            ['رقم المرتجع', <bdi dir="ltr">{record.return.no}</bdi>],
            ['الفاتورة', <Link className="text-brand-800 underline" href={`/admin?view=returns&invoice=${encodeURIComponent(record.return.invoiceId)}`}><bdi dir="ltr">{record.return.invoiceNo}</bdi></Link>],
            ['العميل', record.return.customerName ?? 'عميل نقدي'],
            ['السبب', REASON_LABELS[record.return.reasonCode] ?? record.return.reasonCode],
            ['قيمة المرتجع', money(record.return.total)],
            ['المسترد', money(record.refunds.filter((refund) => refund.status === 'Completed').reduce((sum, refund) => sum + refund.amount, 0))],
            ['معلّق', money(record.refunds.filter((refund) => refund.status === 'Pending').reduce((sum, refund) => sum + refund.amount, 0))],
            ['حالة الفاتورة', invoice ? invoice.state : '—'],
            ['الموظف', record.return.staffName ?? '—'],
            ['التاريخ', record.return.createdAt.slice(0, 16).replace('T', ' ')],
            ['ملاحظات', record.return.notes ?? '—'],
            ['المتبقي على الفاتورة', invoice ? money(invoice.outstanding) : '—'],
          ] as [string, React.ReactNode][]).map(([label, value]) => <div key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-1 block">{value}</strong></div>)}
        </div>
        {refundAllowed && <RefundForm returnId={record.return.id} max={maxRefund} />}
        <h3 className="font-bold">الكميات المرتجعة</h3>
        <Table columns={['الصنف', 'الكمية', 'القيمة', 'السبب', 'الدفعة', 'المصير']}
          rows={record.lines.map((line) => [line.name, line.qty, money(line.lineTotal), REASON_LABELS[line.reasonCode] ?? line.reasonCode,
            line.allocations.map((allocation) => allocation.batchNumber ?? '—').join(' · ') || '—',
            <div className="space-y-1">{line.allocations.map((allocation) => <div key={allocation.id} className="text-xs">
              {dispositionStates[allocation.disposition] ?? allocation.disposition}
              {allocation.disposition === 'quarantined' && !allocation.quarantineDecision && refundAllowed
                ? <QuarantineDecision returnId={record.return.id} allocationId={allocation.id} qty={allocation.qty} />
                : allocation.quarantineDecision ? <span className="text-black/60"> · {allocation.quarantineDecision === 'restocked' ? 'رجع للمخزون' : 'اتلفت'}</span> : null}
            </div>)}</div>])} />
        <h3 className="font-bold">الاستردادات على المرتجع</h3>
        <Table columns={['الاسترداد', 'المبلغ', 'الطريقة', 'الحالة', 'الموظف', 'التاريخ', '']}
          rows={record.refunds.map((refund) => [refund.no, money(refund.amount), refund.method, refundStates[refund.status] ?? refund.status,
            refund.completedByName ?? refund.createdByName ?? '—', (refund.completedAt ?? refund.createdAt).slice(0, 16).replace('T', ' '),
            <RefundActions id={refund.id} status={refund.status} />])} />
      </div>;
    }
    const invoiceKey = params.invoice;
    if (invoiceKey) {
      const invoice = await invoiceForReturn(invoiceKey);
      if (!invoice) return <div className="space-y-3"><Link href="/admin?view=returns" className="btn-ghost">رجوع</Link><p className="card p-4">مفيش فاتورة بالرقم ده.</p></div>;
      return <div className="space-y-4">
        <Link href="/admin?view=returns" className="btn-ghost">رجوع للمرتجعات</Link>
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {([['الفاتورة', <bdi dir="ltr">{invoice.no}</bdi>], ['العميل', invoice.customerName ?? 'عميل نقدي'],
            ['الإجمالي', money(invoice.total)], ['المدفوع', money(invoice.paid)],
            ['المرتجع', money(invoice.returned)], ['المسترد', money(invoice.refunded)],
            ['معلّق', money(invoice.pendingRefunds)], ['الحالة', invoice.state]] as [string, React.ReactNode][]).map(([label, value]) =>
            <div key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-1 block">{value}</strong></div>)}
        </div>
        {createAllowed ? <CreateReturn invoice={invoice} reasons={[...SALES_RETURN_REASONS]} /> : <p className="card p-4 text-sm">الحساب ده مش مسموح له بتسجيل المرتجعات.</p>}
      </div>;
    }
    const page = Math.max(1, Number(params.page ?? 1) || 1);
    const result = await listReturns({
      page, pageSize: 20,
      search: params.q || undefined,
      from: params.from || undefined,
      to: params.to || undefined,
      refund: (['pending', 'completed', 'none'] as const).find((value) => value === params.refund),
    });
    return <div className="space-y-4">
      <form method="get" action="/admin" className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <input type="hidden" name="view" value="returns" />
        <label><span className="label">بحث</span><input className="input" name="q" defaultValue={params.q ?? ''} placeholder="رقم الفاتورة أو اسم العميل" /></label>
        <label><span className="label">من تاريخ</span><input className="input" type="date" dir="ltr" name="from" defaultValue={params.from ?? ''} /></label>
        <label><span className="label">إلى تاريخ</span><input className="input" type="date" dir="ltr" name="to" defaultValue={params.to ?? ''} /></label>
        <label><span className="label">الاسترداد</span><select className="input" name="refund" defaultValue={params.refund ?? ''}>
          <option value="">الكل</option><option value="pending">فيه استرداد معلّق</option><option value="completed">اتردّ فلوسه</option><option value="none">مفيش استرداد</option>
        </select></label>
        <div className="flex items-end"><button className="btn-primary w-full">اعرض</button></div>
      </form>
      {createAllowed && <form method="get" action="/admin" className="card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="view" value="returns" />
        <label className="grow"><span className="label">تسجيل مرتجع من فاتورة</span><input className="input" name="invoice" placeholder="اكتب رقم الفاتورة، مثال INV-12" dir="ltr" /></label>
        <button className="btn-ghost">افتح الفاتورة</button>
      </form>}
      <Table columns={['المرتجع', 'الفاتورة', 'العميل', 'الأصناف', 'القيمة', 'المسترد', 'معلّق', 'الموظف', 'التاريخ', '']}
        rows={result.returns.map((row) => [<bdi dir="ltr">{row.no}</bdi>, <bdi dir="ltr">{row.invoiceNo}</bdi>, row.customerName ?? 'عميل نقدي',
          row.items, money(row.total), money(row.refunded), row.pendingRefunds ? <span className="font-bold text-amber-700">{money(row.pendingRefunds)}</span> : money(0),
          row.staffName ?? '—', row.createdAt.slice(0, 10),
          <Link className="text-brand-800 underline" href={`/admin?view=returns&return=${encodeURIComponent(row.id)}`}>تفاصيل</Link>])} />
      <Pager page={page} pages={result.pages} params={{ view: 'returns', q: params.q, from: params.from, to: params.to, refund: params.refund }} />
    </div>;
  }
  if (view === 'refunds') {
    const status = (['Pending', 'Completed', 'Failed', 'Cancelled'] as const).find((value) => value === params.status);
    const page = Math.max(1, Number(params.page ?? 1) || 1);
    const [result, totals] = await Promise.all([
      listRefunds({ status, page, pageSize: 25 }),
      query<{ status: string; n: number; amount: number }>('select status, count(*)::int as n, coalesce(sum(amount), 0)::float as amount from pharmacy.refunds group by status'),
    ]);
    const total = (state: string) => totals.find((row) => row.status === state);
    return <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(['Pending', 'Completed', 'Failed', 'Cancelled'] as const).map((state) => <div className="card p-4" key={state}>
          <p className="text-xs text-black/60">{refundStates[state]}</p>
          <strong className="mt-2 block text-lg">{money(total(state)?.amount ?? 0)}</strong>
          <span className="text-xs text-black/60">{total(state)?.n ?? 0} عملية</span>
        </div>)}
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link className={status ? 'btn-ghost' : 'btn-primary'} href="/admin?view=refunds">الكل</Link>
        {(['Pending', 'Completed', 'Failed', 'Cancelled'] as const).map((state) =>
          <Link key={state} className={status === state ? 'btn-primary' : 'btn-ghost'} href={`/admin?view=refunds&status=${state}`}>{refundStates[state]}</Link>)}
      </div>
      <Table columns={['الاسترداد', 'الفاتورة', 'المرتجع', 'المبلغ', 'الطريقة', 'الحالة', 'الموظف', 'التاريخ', '']}
        rows={result.refunds.map((refund) => [<bdi dir="ltr">{refund.no}</bdi>, <bdi dir="ltr">{refund.invoiceNo}</bdi>,
          <Link className="text-brand-800 underline" href={`/admin?view=returns&return=${encodeURIComponent(refund.returnId)}`}><bdi dir="ltr">{refund.returnNo}</bdi></Link>,
          money(refund.amount), refund.method,
          <span className={refund.status === 'Pending' ? 'font-bold text-amber-700' : refund.status === 'Completed' ? 'font-bold text-green-700' : 'text-black/60'}>
            {refundStates[refund.status] ?? refund.status}
          </span>,
          refund.completedByName ?? refund.createdByName ?? '—', (refund.completedAt ?? refund.createdAt).slice(0, 16).replace('T', ' '),
          <RefundActions id={refund.id} status={refund.status} />])} />
      <Pager page={page} pages={result.pages} params={{ view: 'refunds', status }} />
      <p className="text-xs text-black/60">المبلغ المعلّق مش محسوب كفلوس اترجعت. الحالة بتتحول لـ«تم» بس لما موظف يقر إن المبلغ خرج فعلًا من الدرج أو المحفظة.</p>
    </div>;
  }
  if (view === 'purchases') {
    const edit = can(staff, 'medicine.create');
    const detailId = params.purchase;
    if (detailId) {
      const [head] = await query<{ id: string; no: string; supplier: string | null; expected: string | null; status: string; total: number }>(
        `select p.id, p.no, s.name as supplier, p.expected::text as expected, p.status, p.total::float as total
           from pharmacy.purchases p left join pharmacy.suppliers s on s.id = p.supplier_id where p.id = $1`, [detailId]);
      if (!head) return <p className="card p-4">طلب الشراء مش موجود.</p>;
      const [items, receipts, returnable] = await Promise.all([
        query<{ id: string; name: string; ordered: number; received: number; remaining: number; cost: number; batch_number: string | null; expiry_date: string | null }>(
          `select id::text as id, name, qty as ordered, received_quantity as received, greatest(qty - received_quantity, 0) as remaining,
                  cost::float as cost, batch_number, expiry_date::text as expiry_date
             from pharmacy.purchase_items where purchase_id = $1 order by id`, [head.id]),
        listReceipts(head.id),
        purchaseForReturn(head.id),
      ]);
      const receiveAllowed = can(staff, 'purchase.receive');
      const returnAllowed = can(staff, 'purchase.return.create');
      return <div className="space-y-4">
        <Link href="/admin?view=purchases" className="btn-ghost">رجوع للمشتريات</Link>
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {([['طلب الشراء', <bdi dir="ltr">{head.no}</bdi>], ['المورد', head.supplier ?? 'مش محدد'],
            ['متوقع', head.expected ?? 'مش محدد'], ['الحالة', states[head.status] ?? head.status],
            ['الإجمالي المطلوب', money(head.total)],
            ['المستلم بالقيمة', money(receipts.reduce((sum, receipt) => sum + receipt.total, 0))],
            ['عدد التسليمات', receipts.length],
            ['المتبقي', items.reduce((sum, item) => sum + item.remaining, 0)]] as [string, React.ReactNode][]).map(([label, value]) =>
            <div key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-1 block">{value}</strong></div>)}
        </div>
        <h3 className="font-bold">الكميات</h3>
        <Table columns={['الصنف', 'المطلوب', 'المستلم', 'المتبقي', 'سعر الوحدة', 'دفعة الطلب', 'صلاحية الطلب']}
          rows={items.map((item) => [item.name, item.ordered,
            <span className="font-bold">{item.received}</span>,
            <span className={item.remaining > 0 ? 'font-bold text-amber-700' : 'text-green-700'}>{item.remaining}</span>,
            money(item.cost), <bdi dir="ltr">{item.batch_number ?? '—'}</bdi>, item.expiry_date ?? '—'])} />
        {receiveAllowed && head.status !== 'Received' && <ReceiveDelivery purchaseId={head.id} purchaseNo={head.no} items={items.map((item) => ({
          id: item.id, name: item.name, ordered: item.ordered, received: item.received, remaining: item.remaining,
          cost: item.cost, batchNumber: item.batch_number, expiryDate: item.expiry_date,
        }))} />}
        <h3 className="font-bold">سجل التسليمات</h3>
        <Table columns={['التسليم', 'المرجع', 'القيمة', 'الموظف', 'التاريخ', 'التفاصيل']}
          rows={receipts.map((receipt) => [<bdi dir="ltr">{receipt.no}</bdi>, receipt.reference ?? '—', money(receipt.total),
            receipt.staffName ?? '—', receipt.receivedAt.slice(0, 16).replace('T', ' '),
            <span className="text-xs text-black/60">{receipt.lines.map((line) => `${line.name} ${line.qty}`).join(' · ')}</span>])} />
        {returnAllowed && returnable && <PurchaseReturnForm purchase={returnable} reasons={[...PURCHASE_RETURN_REASONS]} />}
      </div>;
    }
    const [rows, suppliers, items] = await Promise.all([
      query<{id:string; no:string; supplier:string | null; day:string; expected:string | null; status:string; total:number; received:number; remaining:number}>(
        `select p.id, p.no, s.name as supplier, p.created_at::text as day, p.expected::text, p.status, p.total::float,
                /* Purchases received before delivery records existed carry their value on the
                   purchase itself; counting only receipts would show them as nothing received. */
                (case when p.status = 'Received' then coalesce(rec.value, p.total) else coalesce(rec.value, 0) end)::float as received,
                greatest(p.total - (case when p.status = 'Received' then coalesce(rec.value, p.total) else coalesce(rec.value, 0) end), 0)::float as remaining
           from pharmacy.purchases p left join pharmacy.suppliers s on s.id=p.supplier_id
           left join (select r.purchase_id, sum(ri.line_total)::numeric as value from pharmacy.purchase_receipt_items ri
                        join pharmacy.purchase_receipts r on r.id = ri.receipt_id group by r.purchase_id) rec on rec.purchase_id = p.id
          order by p.created_at desc limit 100`),
      edit ? query<{id:string; name:string}>('select id,name from pharmacy.suppliers order by name') : [],
      edit ? query<{id:string; name:string; buy:number}>('select id,name,buy::float as buy from pharmacy.medicines where active order by name') : [],
    ]);
    return <div className="space-y-4">{edit && <PurchaseForm suppliers={suppliers} items={items} />}
      <Table columns={['طلب الشراء','المورد','التاريخ','متوقع','الحالة','الإجمالي','المستلم','المتبقي','']}
        rows={rows.map((row) => [<bdi dir="ltr">{row.no}</bdi>,row.supplier ?? 'مش محدد',row.day,row.expected ?? 'مش محدد',
          row.status === 'Received' ? <Badge tone="success">اتستلم</Badge> : row.status === 'Partially received' ? <Badge tone="warning">استلام جزئي</Badge> : <Badge tone="neutral">قيد الانتظار</Badge>,
          money(row.total),money(row.received),
          <span className={row.remaining > 0 ? 'font-bold text-amber-700' : 'text-green-700'}>{money(row.remaining)}</span>,
          <Link className="text-brand-800 underline" href={`/admin?view=purchases&purchase=${encodeURIComponent(row.id)}`}>استلام وتفاصيل</Link>])} /></div>;
  }
  if (view === 'suppliers') {
    const summary = await supplierSummary();
    const detailId = params.supplier;
    if (detailId) {
      const supplier = summary.find((row) => row.id === detailId);
      if (!supplier) return <p className="card p-4">المورد مش موجود.</p>;
      const [ledger, payments, outstanding] = await Promise.all([
        listLedger(detailId, 1, 100),
        listPayments(detailId, { pageSize: 50 }),
        outstandingPurchases(detailId),
      ]);
      const payAllowed = can(staff, 'supplier.payment.create');
      const openPurchases = outstanding.filter((purchase) => purchase.remaining > 0);
      return <div className="space-y-4">
        <Link href="/admin?view=suppliers" className="btn-ghost">رجوع للموردين</Link>
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {([['المورد', supplier.name], ['الشروط', supplier.terms ?? 'مش محدد'],
            ['المستحق للمورد', money(supplier.ledgerBalance)], ['إجمالي المشتريات المستلمة', money(supplier.purchased)],
            ['إجمالي المدفوع', money(supplier.paid)], ['إجمالي المرتجعات', money(supplier.returned)],
            ['عدد طلبات الشراء', supplier.purchases], ['آخر طلب', supplier.lastOrder ?? 'لسه مفيش طلبات']] as [string, React.ReactNode][]).map(([label, value]) =>
            <div key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-1 block">{value}</strong></div>)}
        </div>
        {payAllowed && <SupplierPaymentForm supplierId={supplier.id} outstanding={openPurchases.map((purchase) => ({ id: purchase.id, no: purchase.no, remaining: purchase.remaining }))} />}
        <h3 className="font-bold">المدفوعات</h3>
        <Table columns={['الدفعة', 'المبلغ', 'الطريقة', 'طلب الشراء', 'المرجع', 'الموظف', 'التاريخ']}
          rows={payments.payments.map((payment) => [<bdi dir="ltr">{payment.no}</bdi>, money(payment.amount), payment.method,
            payment.purchaseNo ?? 'دفعة عامة', payment.reference ?? '—', payment.staffName ?? '—', payment.createdAt.slice(0, 16).replace('T', ' ')])} />
        <h3 className="font-bold">طلبات الشراء والمتبقي</h3>
        <Table columns={['طلب الشراء', 'المتوقع', 'المستلم بالقيمة', 'المدفوع', 'المرتجع', 'المتبقي']}
          rows={outstanding.map((purchase) => [<bdi dir="ltr">{purchase.no}</bdi>, purchase.expected ?? 'مش محدد',
            money(purchase.received), money(purchase.paid), money(purchase.returned),
            <span className={purchase.remaining > 0 ? 'font-bold text-amber-700' : 'text-green-700'}>{money(purchase.remaining)}</span>])} />
        <h3 className="font-bold">كشف حساب المورد</h3>
        <Table columns={['الحركة', 'المبلغ', 'المرجع', 'ملاحظات', 'الموظف', 'التاريخ']}
          rows={ledger.entries.map((entry) => [LEDGER_LABELS[entry.kind] ?? entry.kind,
            <span className={entry.amount >= 0 ? 'font-bold' : 'font-bold text-green-700'} dir="ltr">{money(entry.amount)}</span>,
            entry.referenceId ? <bdi dir="ltr" className="text-xs">{entry.referenceType} · {entry.referenceId}</bdi> : '—',
            entry.note ?? '—', entry.staffName ?? '—', entry.createdAt.slice(0, 16).replace('T', ' ')])} />
        <p className="text-xs text-black/60">الرصيد بيتحسب من كشف الحساب: المشتريات المستلمة بتزيد المستحق، والمدفوعات والمرتجعات بتنقصه. الرصيد الافتتاحي بيمثّل رصيد المورد وقت ترقية النظام.</p>
      </div>;
    }
    return <Table columns={['المورد', 'الشروط', 'المستحق', 'المشتريات', 'المدفوع', 'المرتجعات', 'آخر طلب', '']}
      rows={summary.map((row) => [
        <Link className="font-semibold text-brand-800 underline" href={`/admin?view=suppliers&supplier=${encodeURIComponent(row.id)}`}>{row.name}</Link>,
        row.terms ?? 'مش محدد', money(row.ledgerBalance), money(row.purchased), money(row.paid), money(row.returned),
        row.lastOrder ?? 'لسه مفيش طلبات',
        <Link className="text-brand-800 underline" href={`/admin?view=suppliers&supplier=${encodeURIComponent(row.id)}`}>كشف الحساب</Link>])} />;
  }
  if (view === 'supplier-returns') {
    const detailId = params.return;
    if (detailId) {
      const record = await getPurchaseReturn(detailId);
      if (!record) return <p className="card p-4">مرتجع المورد مش موجود.</p>;
      return <div className="space-y-4">
        <Link href="/admin?view=supplier-returns" className="btn-ghost">رجوع لمرتجعات الموردين</Link>
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {([['رقم المرتجع', <bdi dir="ltr">{record.return.no}</bdi>],
            ['طلب الشراء', <Link className="text-brand-800 underline" href={`/admin?view=purchases&purchase=${encodeURIComponent(record.return.purchaseId)}`}><bdi dir="ltr">{record.return.purchaseNo}</bdi></Link>],
            ['المورد', record.return.supplierName ?? '—'],
            ['السبب', REASON_LABELS[record.return.reasonCode] ?? record.return.reasonCode],
            ['قيمة الرصيد', money(record.return.total)], ['الموظف', record.return.staffName ?? '—'],
            ['التاريخ', record.return.createdAt.slice(0, 16).replace('T', ' ')], ['ملاحظات', record.return.notes ?? '—']] as [string, React.ReactNode][]).map(([label, value]) =>
            <div key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-1 block">{value}</strong></div>)}
        </div>
        <Table columns={['الصنف', 'الكمية', 'سعر الوحدة', 'القيمة', 'الدفعة', 'الصلاحية']}
          rows={record.lines.map((line) => [line.name, line.qty, money(line.unitCost), money(line.lineTotal),
            <bdi dir="ltr">{line.batchNumber ?? '—'}</bdi>, line.expiryDate ?? '—'])} />
      </div>;
    }
    const purchaseId = params.purchase;
    if (purchaseId) {
      const purchase = await purchaseForReturn(purchaseId);
      if (!purchase) return <div className="space-y-3"><Link href="/admin?view=supplier-returns" className="btn-ghost">رجوع</Link><p className="card p-4">طلب الشراء مش موجود.</p></div>;
      return <div className="space-y-4">
        <Link href="/admin?view=supplier-returns" className="btn-ghost">رجوع لمرتجعات الموردين</Link>
        <div className="card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {([['طلب الشراء', <bdi dir="ltr">{purchase.no}</bdi>], ['المورد', purchase.supplierName ?? '—'],
            ['الحالة', states[purchase.status] ?? purchase.status]] as [string, React.ReactNode][]).map(([label, value]) =>
            <div key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-1 block">{value}</strong></div>)}
        </div>
        <PurchaseReturnForm purchase={purchase} reasons={[...PURCHASE_RETURN_REASONS]} />
      </div>;
    }
    const page = Math.max(1, Number(params.page ?? 1) || 1);
    const [result, purchases] = await Promise.all([
      listPurchaseReturns(page, 25),
      can(staff, 'purchase.return.create')
        ? query<{ id: string; no: string; supplier: string | null }>(
          `select p.id, p.no, s.name as supplier from pharmacy.purchases p left join pharmacy.suppliers s on s.id = p.supplier_id
            where p.supplier_id is not null order by p.created_at desc limit 100`)
        : Promise.resolve([]),
    ]);
    return <div className="space-y-4">
      {purchases.length > 0 && <form method="get" action="/admin" className="card flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="view" value="supplier-returns" />
        <label className="grow"><span className="label">مرتجع جديد من طلب شراء</span>
          <select className="input" name="purchase" defaultValue="">
            <option value="">اختار طلب الشراء</option>
            {purchases.map((purchase) => <option key={purchase.id} value={purchase.id}>{purchase.no} · {purchase.supplier ?? 'بدون مورد'}</option>)}
          </select></label>
        <button className="btn-ghost">افتح الطلب</button>
      </form>}
      <Table columns={['المرتجع', 'طلب الشراء', 'المورد', 'السبب', 'القيمة', 'الموظف', 'التاريخ', '']}
        rows={result.returns.map((row) => [<bdi dir="ltr">{row.no}</bdi>,
          <Link className="text-brand-800 underline" href={`/admin?view=purchases&purchase=${encodeURIComponent(row.purchaseId)}`}><bdi dir="ltr">{row.purchaseNo}</bdi></Link>,
          row.supplierName ?? '—', REASON_LABELS[row.reasonCode] ?? row.reasonCode, money(row.total),
          row.staffName ?? '—', row.createdAt.slice(0, 10),
          <Link className="text-brand-800 underline" href={`/admin?view=supplier-returns&return=${encodeURIComponent(row.id)}`}>تفاصيل</Link>])} />
    </div>;
  }
  if (view === 'reconcile') {
    const [stockDrift, supplierDrift, invoiceDrift, refundDrift, receivedDrift, negativeBatches] = await Promise.all([
      query<{ name: string; cache: number; batches: number }>(
        `select m.name, m.qty as cache, coalesce(sum(b.available_quantity), 0)::int as batches
           from pharmacy.medicines m left join pharmacy.medicine_batches b on b.medicine_id = m.id
          where m.active group by m.id having m.qty <> coalesce(sum(b.available_quantity), 0) order by m.name limit 50`),
      query<{ name: string; cache: number; ledger: number }>(
        `select s.name, s.balance::float as cache, coalesce(sum(e.amount), 0)::float as ledger
           from pharmacy.suppliers s left join pharmacy.supplier_ledger_entries e on e.supplier_id = s.id
          group by s.id having s.balance <> coalesce(sum(e.amount), 0) order by s.name limit 50`),
      query<{ no: string; total: number; computed: number; lines: number }>(
        `select i.no, i.total::float as total, (i.subtotal - i.discount + i.vat)::float as computed,
                coalesce((select sum(it.line_total) from pharmacy.invoice_items it where it.invoice_id = i.id), 0)::float as lines
           from pharmacy.invoices i
          where abs(i.total - (i.subtotal - i.discount + i.vat)) > 0.01
             or abs(i.subtotal - coalesce((select sum(it.line_total) from pharmacy.invoice_items it where it.invoice_id = i.id), 0)) > 0.01
          order by i.created_at desc limit 50`),
      query<{ no: string; refunded: number; returned: number }>(
        `select i.no,
                coalesce((select sum(f.amount) from pharmacy.refunds f where f.invoice_id = i.id and f.status = 'Completed'), 0)::float as refunded,
                coalesce((select sum(si.line_total) from pharmacy.sales_return_items si
                            join pharmacy.sales_returns sr on sr.id = si.return_id where sr.invoice_id = i.id), 0)::float as returned
           from pharmacy.invoices i
          where coalesce((select sum(f.amount) from pharmacy.refunds f where f.invoice_id = i.id and f.status = 'Completed'), 0)
              > coalesce((select sum(si.line_total) from pharmacy.sales_return_items si
                            join pharmacy.sales_returns sr on sr.id = si.return_id where sr.invoice_id = i.id), 0) + 0.01
          order by i.created_at desc limit 50`),
      query<{ no: string; name: string; received: number; receipts: number }>(
        `select p.no, i.name, i.received_quantity as received, coalesce(sum(ri.qty), 0)::int as receipts
           from pharmacy.purchase_items i join pharmacy.purchases p on p.id = i.purchase_id
           left join pharmacy.purchase_receipt_items ri on ri.purchase_item_id = i.id
          group by i.id, p.no, i.name, i.received_quantity having i.received_quantity <> coalesce(sum(ri.qty), 0) limit 50`),
      query<{ batch_number: string; name: string; available: number }>(
        `select b.batch_number, m.name, b.available_quantity as available from pharmacy.medicine_batches b
           join pharmacy.medicines m on m.id = b.medicine_id where b.available_quantity < 0 limit 50`),
    ]);
    const clean = !stockDrift.length && !supplierDrift.length && !invoiceDrift.length && !refundDrift.length && !receivedDrift.length && !negativeBatches.length;
    return <div className="space-y-5">
      <p className="card p-4 text-sm">{clean
        ? 'كل الأرقام متطابقة: مخزون الأصناف = مجموع الدفعات، رصيد كل مورد = كشف حسابه، وإجماليات الفواتير والاستردادات والمستلم متسقة.'
        : 'فيه فروق محتاجة مراجعة. الجداول تحت بتعرضها زي ما هي، والنظام مش بيصلّحها تلقائيًا.'}</p>
      <section className="space-y-2"><h3 className="font-bold">مخزون الصنف مقابل مجموع الدفعات</h3>
        <Table columns={['الصنف', 'المخزون المسجّل', 'مجموع الدفعات']} rows={stockDrift.map((row) => [row.name, row.cache, row.batches])} /></section>
      <section className="space-y-2"><h3 className="font-bold">رصيد المورد مقابل كشف الحساب</h3>
        <Table columns={['المورد', 'الرصيد المسجّل', 'كشف الحساب']} rows={supplierDrift.map((row) => [row.name, money(row.cache), money(row.ledger)])} /></section>
      <section className="space-y-2"><h3 className="font-bold">إجماليات الفواتير</h3>
        <Table columns={['الفاتورة', 'الإجمالي', 'المحسوب', 'مجموع البنود']} rows={invoiceDrift.map((row) => [<bdi dir="ltr">{row.no}</bdi>, money(row.total), money(row.computed), money(row.lines)])} /></section>
      <section className="space-y-2"><h3 className="font-bold">استردادات أكبر من قيمة المرتجعات</h3>
        <Table columns={['الفاتورة', 'المسترد', 'قيمة المرتجعات']} rows={refundDrift.map((row) => [<bdi dir="ltr">{row.no}</bdi>, money(row.refunded), money(row.returned)])} /></section>
      <section className="space-y-2"><h3 className="font-bold">المستلم على بنود الشراء مقابل التسليمات</h3>
        <Table columns={['طلب الشراء', 'الصنف', 'المسجّل مستلم', 'مجموع التسليمات']} rows={receivedDrift.map((row) => [<bdi dir="ltr">{row.no}</bdi>, row.name, row.received, row.receipts])} /></section>
      <section className="space-y-2"><h3 className="font-bold">دفعات بكمية سالبة</h3>
        <Table columns={['الصنف', 'الدفعة', 'الكمية']} rows={negativeBatches.map((row) => [row.name, <bdi dir="ltr">{row.batch_number}</bdi>, row.available])} /></section>
    </div>;
  }
  if (view === 'reports') {
    if (!can(staff, 'report.view')) return <p className="card p-4">التقارير متاحة لصاحب الحساب والصيدلي.</p>;
    const search = new URLSearchParams();
    for (const key of ['range', 'from', 'to', 'group']) {
      const value = params[key];
      if (value) search.set(key, value);
    }
    let query;
    try {
      query = parseReportQuery(search);
    } catch {
      return <p className="card p-4">التاريخ غير صحيح. اختار فترة تانية.</p>;
    }
    const [sales, profit, stock] = await Promise.all([
      salesReport(query.range, query.group),
      profitReport(query.range, query.group),
      inventoryReport(query.range),
    ]);
    const exportLink = (name: string) => {
      const link = new URLSearchParams(search);
      link.set('format', 'csv');
      return `/api/admin/reports/${name}?${link.toString()}`;
    };
    const ranges: [string, string][] = [['today', 'اليوم'], ['week', 'الأسبوع'], ['month', 'الشهر'], ['custom', 'فترة مخصصة']];
    return <div className="space-y-6">
      <form method="get" action="/admin" className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <input type="hidden" name="view" value="reports" />
        <label><span className="label">الفترة</span><select className="input" name="range" defaultValue={params.range ?? 'today'}>
          {ranges.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label><span className="label">من</span><input className="input" type="date" dir="ltr" name="from" defaultValue={params.from ?? ''} /></label>
        <label><span className="label">إلى</span><input className="input" type="date" dir="ltr" name="to" defaultValue={params.to ?? ''} /></label>
        <label><span className="label">التجميع</span><select className="input" name="group" defaultValue={params.group ?? query.group}>
          <option value="day">يومي</option><option value="month">شهري</option>
        </select></label>
        <div className="flex items-end"><button className="btn-primary w-full">اعرض</button></div>
      </form>
      <p className="text-sm text-black/60">الفترة: {sales.range.from} → {sales.range.to}</p>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">المبيعات</h3>
          <a className="btn-ghost" href={exportLink('sales')}>تصدير CSV</a>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {([['إجمالي المبيعات', money(sales.totals.revenue)], ['عدد الفواتير', sales.totals.count],
            ['متوسط الفاتورة', money(sales.totals.average)], ['صافي بعد المرتجعات', money(sales.totals.net)],
            ['كاش', money(sales.totals.cash)], ['آجل', money(sales.totals.credit)],
            ['مرتجعات', money(sales.totals.returned)], ['مبالغ اتردّت', money(sales.totals.refunded)]] as [string, React.ReactNode][]).map(([label, value]) =>
            <div className="card p-4" key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-2 block text-lg">{value}</strong></div>)}
        </div>
        <Table columns={['الفترة', 'المبيعات', 'الفواتير', 'كاش', 'آجل', 'مرتجعات', 'استردادات', 'الصافي', 'المتوسط']}
          rows={sales.rows.map((row) => [row.bucket, money(row.revenue), row.count, money(row.cash), money(row.credit),
            money(row.returned), money(row.refunded), money(row.net), money(row.average)])} />
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">الأرباح</h3>
          <a className="btn-ghost" href={exportLink('profit')}>تصدير CSV</a>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {([['صافي المبيعات', money(profit.totals.revenue)], ['تكلفة البضاعة', money(profit.totals.cost)],
            ['الربح الإجمالي', money(profit.totals.profit)], ['الهامش', `${profit.totals.margin}%`]] as [string, React.ReactNode][]).map(([label, value]) =>
            <div className="card p-4" key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-2 block text-lg">{value}</strong></div>)}
        </div>
        <Table columns={['الفترة', 'المبيعات', 'المرتجعات', 'صافي المبيعات', 'التكلفة', 'الربح', 'الهامش %', 'بتكلفة غير معروفة']}
          rows={profit.rows.map((row) => [row.bucket, money(row.revenue), money(row.returned), money(row.revenue - row.returned),
            money(row.cost), <span className={row.profit < 0 ? 'font-bold text-red-700' : 'font-bold text-green-700'}>{money(row.profit)}</span>,
            row.margin, row.unknownCost || '—'])} />
        <p className="text-xs text-black/60">التكلفة بتتحسب من سعر الدفعة اللي خرجت منها البيعة فعلًا، والمرتجع بيرجّع تكلفته. البنود اللي دفعتها من غير سعر مسجّل مش بتتحسب بتكلفة صفر، وبتظهر هنا لوحدها.</p>
        {profit.unknownInvoices.length > 0 && <div className="card p-4 text-sm">
          <p className="font-semibold text-amber-800">فواتير فيها بنود بتكلفة غير معروفة ({profit.totals.unknownCost})</p>
          <p className="mt-1 text-xs text-black/60">{profit.unknownInvoices.map((invoice) => `${invoice.no} (${invoice.day})`).join(' · ')}</p>
        </div>}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">المخزون</h3>
          <a className="btn-ghost" href={exportLink('inventory')}>تصدير CSV</a>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {([['قيمة المخزون الصالح', money(stock.valuation.sellable)], ['قيمة المنتهي', money(stock.valuation.expired)],
            ['إجمالي الوحدات', stock.totalUnits], ['الأصناف النشطة', stock.activeMedicines],
            ['تحت الحد الأدنى', stock.lowStock.length], ['خلصت', stock.outOfStock.length],
            ['دفعات قرب الانتهاء', stock.nearExpiry.length], ['دفعات منتهية', stock.expired.length]] as [string, React.ReactNode][]).map(([label, value]) =>
            <div className="card p-4" key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-2 block text-lg">{value}</strong></div>)}
        </div>
        <h4 className="font-bold">الأكثر مبيعًا</h4>
        <Table columns={['الصنف', 'اتباع', 'اترجّع', 'الصافي', 'قيمة المبيعات']}
          rows={stock.bestSellers.map((row) => [row.name, row.sold, row.returned, row.net, money(row.revenue)])} />
        <h4 className="font-bold">أصناف تحت الحد الأدنى</h4>
        <Table columns={['الصنف', 'المخزون', 'الحد الأدنى']} rows={stock.lowStock.map((row) => [row.name, row.qty, row.min])} />
        <h4 className="font-bold">أصناف خلصت</h4>
        <Table columns={['الصنف']} rows={stock.outOfStock.map((row) => [row.name])} />
        <h4 className="font-bold">دفعات قرب الانتهاء (٩٠ يوم)</h4>
        <Table columns={['الصنف', 'الدفعة', 'الصلاحية', 'باقي أيام', 'الكمية']}
          rows={stock.nearExpiry.map((row) => [row.name, <bdi dir="ltr">{row.batchNumber}</bdi>, row.expiryDate, row.daysLeft, row.quantity])} />
        <h4 className="font-bold text-red-800">دفعات منتهية</h4>
        <Table columns={['الصنف', 'الدفعة', 'الصلاحية', 'منتهية منذ', 'الكمية']}
          rows={stock.expired.map((row) => [row.name, <bdi dir="ltr">{row.batchNumber}</bdi>, row.expiryDate, Math.abs(row.daysLeft), row.quantity])} />
        <p className="text-xs text-black/60">التقييم من الكميات المتبقية في كل دفعة مضروبة في تكلفتها المسجّلة، والمنتهي بيتقيّم لوحده ومش بيتحسب مخزون قابل للبيع. دفعات بتكلفة صفر: {stock.valuation.unknownCostBatches}.</p>
      </section>
    </div>;
  }
  if (view === 'supplier-review') {
    const rows = await supplierReview();
    const statusStyle: Record<string, string> = {
      Matched: 'bg-green-50 text-green-800',
      'Difference Found': 'bg-red-50 text-red-800',
      'Missing Historical Data': 'bg-amber-50 text-amber-900',
      'Needs Manual Review': 'bg-amber-50 text-amber-900',
    };
    const statusLabel: Record<string, string> = {
      Matched: 'مطابق',
      'Difference Found': 'فيه فرق',
      'Missing Historical Data': 'بيانات تاريخية ناقصة',
      'Needs Manual Review': 'محتاج مراجعة يدوية',
    };
    const totals = rows.reduce((sum, row) => ({
      stored: sum.stored + row.stored, calculated: sum.calculated + row.calculated, difference: sum.difference + row.difference,
    }), { stored: 0, calculated: 0, difference: 0 });
    return <div className="space-y-4">
      <p className="card p-4 text-sm">الصفحة دي للعرض بس. بتحسب رصيد كل مورد من المستندات (مشتريات مستلمة − دفعات − مرتجعات) وتقارنه بالرصيد المسجّل، ومش بتعدّل أي رصيد. الرصيد الافتتاحي معروض للعلم ومش بيتضاف، لأن الأرصدة الحالية اتبنت على المستندات نفسها.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {([['إجمالي الأرصدة المسجّلة', money(totals.stored)], ['الإجمالي المحسوب من السجل', money(totals.calculated)], ['إجمالي الفرق', money(totals.difference)]] as [string, React.ReactNode][]).map(([label, value]) =>
          <div className="card p-4" key={label}><p className="text-xs text-black/60">{label}</p><strong className="mt-2 block text-lg">{value}</strong></div>)}
      </div>
      <div className="card overflow-x-auto"><table className="w-full text-right text-sm">
        <thead className="border-b bg-brand-50"><tr>
          {['المورد', 'الرصيد المسجّل', 'مشتريات مستلمة', 'دفعات', 'مرتجعات', 'المحسوب', 'الفرق', 'الحالة'].map((column) =>
            <th scope="col" className="whitespace-nowrap px-3 py-3" key={column}>{column}</th>)}
        </tr></thead>
        <tbody className="divide-y">{rows.map((row) => <tr key={row.id}>
          <td className="px-3 py-3 align-top"><Link className="font-semibold text-brand-800 underline" href={`/admin?view=suppliers&supplier=${encodeURIComponent(row.id)}`}>{row.name}</Link>
            <span className="block text-xs text-black/60">افتتاحي {money(row.opening)}</span>
            {row.legacyPaid > 0 && <span className="block text-xs text-black/60">مسجّل قديمًا كمدفوع: {money(row.legacyPaid)}</span>}
            {row.note && <span className="mt-1 block text-xs text-black/60">{row.note}</span>}</td>
          <td className="px-3 py-3 align-top">{money(row.stored)}</td>
          <td className="px-3 py-3 align-top">{money(row.received)}</td>
          <td className="px-3 py-3 align-top">{money(row.payments)}</td>
          <td className="px-3 py-3 align-top">{money(row.returns)}</td>
          <td className="px-3 py-3 align-top">{money(row.calculated)}</td>
          <td className="px-3 py-3 align-top"><span className={Math.abs(row.difference) > 0.005 ? 'font-bold text-red-700' : 'text-green-700'}>{money(row.difference)}</span></td>
          <td className="px-3 py-3 align-top"><span className={`whitespace-nowrap rounded-full px-2 py-1 text-xs ${statusStyle[row.status] ?? ''}`}>{statusLabel[row.status] ?? row.status}</span></td>
        </tr>)}</tbody>
      </table></div>
      <p className="text-xs text-black/60">المحسوب = المشتريات المستلمة − الدفعات − المرتجعات، وهو الأساس اللي اتبنت عليه الأرصدة. الرصيد الافتتاحي معروض للعلم بس ومش بيتضاف فوقهم، لأن إعادة البناء استبدلته. الفرق معناه إن الرصيد المسجّل والمستندات مش متفقين. المبالغ المسجّلة في purchases.paid حقل قديم وبتتعرض للعلم بس ومش بتُحتسب كدفعة، لأن بعض الأرصدة اتبنت وهي متضمنة بالفعل. الطلبات اللي من غير بنود بتظهر كـ«بيانات تاريخية ناقصة» لأن قيمتها مش قابلة للتأكيد من السجلات.</p>
    </div>;
  }
  if (view === 'sales') {
    const rows = await query<{no:string; total:number; payment:string; status:string; day:string}>("select no, total::float, payment, status, (created_at at time zone 'Africa/Cairo')::date::text as day from pharmacy.invoices order by created_at desc limit 100");
    return <Table columns={['الفاتورة','التاريخ','الإجمالي','الدفع','الحالة']} rows={rows.map((row) => [row.no,row.day,money(row.total),states[row.payment] ?? row.payment,states[row.status] ?? row.status])} />;
  }
  const today = todayInCairo();
  const weekStart = new Date(`${today}T00:00:00Z`);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const trendRange = { from: weekStart.toISOString().slice(0, 10), to: today, label: '٧ أيام' };
  const [daySales, dayProfit, stock, trend, recentSales, recentPurchases] = await Promise.all([
    salesReport({ from: today, to: today, label: 'اليوم' }, 'day'),
    profitReport({ from: today, to: today, label: 'اليوم' }, 'day'),
    inventoryReport({ from: today, to: today, label: 'اليوم' }),
    salesReport(trendRange, 'day'),
    query<{ no: string; total: number; payment: string; status: string; at: string; customer: string | null }>(
      `select i.no, i.total::float as total, i.payment, i.status, i.created_at::text as at, c.name as customer
         from pharmacy.invoices i left join pharmacy.customers c on c.id = i.customer_id
        order by i.created_at desc limit 6`),
    query<{ no: string; supplier: string | null; status: string; total: number; at: string }>(
      `select p.no, s.name as supplier, p.status, p.total::float as total, p.created_at::text as at
         from pharmacy.purchases p left join pharmacy.suppliers s on s.id = p.supplier_id
        order by p.created_at desc limit 5`),
  ]);
  const peak = Math.max(1, ...trend.rows.map((row) => row.revenue));
  const alerts: { tone: 'warning' | 'danger' | 'info'; text: string; href: string; cta: string }[] = [];
  if (stock.expired.length) alerts.push({ tone: 'danger', text: `${stock.expired.length} دفعة منتهية الصلاحية فيها ${stock.expiredUnits} وحدة، مش للبيع.`, href: '/admin?view=expiry', cta: 'راجع الصلاحية' });
  if (stock.lowStock.length) alerts.push({ tone: 'warning', text: `${stock.lowStock.length} صنف وصل للحد الأدنى أو أقل.`, href: '/admin?view=inventory', cta: 'راجع المخزون' });
  if (stock.outOfStock.length) alerts.push({ tone: 'info', text: `${stock.outOfStock.length} صنف خلص من المخزون.`, href: '/admin?view=inventory', cta: 'اعرض الأصناف' });
  const paymentLabel: Record<string, string> = { Cash: 'كاش', Card: 'بطاقة', Wallet: 'محفظة', Credit: 'آجل' };
  return <div className="space-y-6">
    <PageHeader
      title="لوحة المتابعة"
      description={`ملخص ${today} بتوقيت القاهرة. كل الأرقام من الحركات المسجّلة فعلًا.`}
      actions={<>
        <Link className="btn-secondary" href="/admin?view=reports">التقارير</Link>
        <Link className="btn-primary" href="/admin?view=pos">فاتورة جديدة</Link>
      </>}
    />

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="مبيعات اليوم" value={money(daySales.totals.revenue)} hint={`${daySales.totals.count} فاتورة · ${money(daySales.totals.cash)} كاش`} tone="brand" icon={IconCart} />
      <Stat label="ربح اليوم" value={money(dayProfit.totals.profit)} hint={`هامش ${dayProfit.totals.margin}% · تكلفة ${money(dayProfit.totals.cost)}`} tone={dayProfit.totals.profit < 0 ? 'danger' : 'brand'} icon={IconReceipt} />
      <Stat label="قيمة المخزون" value={money(stock.valuation.sellable)} hint={`${stock.totalUnits} وحدة · ${stock.activeMedicines} صنف نشط`} icon={IconBox} />
      <Stat label="قرب الانتهاء" value={stock.nearExpiry.length} hint={`${stock.expired.length} دفعة منتهية`} tone={stock.expired.length ? 'warning' : 'neutral'} icon={IconCalendar} />
    </div>

    {alerts.length > 0 && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {alerts.map((alert) => <div key={alert.text} className="card flex items-center justify-between gap-3 p-3">
        <div className="flex items-start gap-2">
          <span className={`mt-0.5 ${alert.tone === 'danger' ? 'text-danger-600' : alert.tone === 'warning' ? 'text-warning-700' : 'text-info-700'}`}><IconAlert width={16} height={16} /></span>
          <p className="text-sm">{alert.text}</p>
        </div>
        <Link className="btn-ghost btn-sm shrink-0" href={alert.href}>{alert.cta}</Link>
      </div>)}
    </div>}

    <section className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
      <div className="card">
        <div className="surface-head flex items-center justify-between">
          <h3 className="section-title">مبيعات آخر ٧ أيام</h3>
          <Link className="btn-ghost btn-sm" href="/admin?view=reports&range=week">التفاصيل</Link>
        </div>
        <div className="p-4">
          <div className="flex h-44 items-stretch gap-2">
            {trend.rows.map((row) => <div key={row.bucket} className="flex min-w-0 flex-1 flex-col items-center">
              <span className="num h-4 text-[10px] leading-4 text-black/45">{row.revenue ? Math.round(row.revenue) : ''}</span>
              <div className="relative w-full flex-1">
                <div
                  className="absolute inset-x-0 bottom-0 rounded-t bg-brand-500/85"
                  style={{ height: `${Math.max(3, (row.revenue / peak) * 100)}%` }}
                  title={`${row.bucket}: ${money(row.revenue)}`}
                />
              </div>
              <span className="mt-1.5 truncate text-[10px] text-black/45">{row.bucket.slice(5)}</span>
            </div>)}
          </div>
          <p className="mt-3 text-xs text-black/45">إجمالي الأسبوع {money(trend.totals.revenue)} من {trend.totals.count} فاتورة، وصافي بعد المرتجعات {money(trend.totals.net)}.</p>
        </div>
      </div>

      <div className="card">
        <div className="surface-head flex items-center justify-between">
          <h3 className="section-title">أصناف محتاجة طلب</h3>
          <Link className="btn-ghost btn-sm" href="/admin?view=inventory">المخزون</Link>
        </div>
        <ul className="divide-y divide-line">
          {[...stock.lowStock, ...stock.outOfStock.map((item) => ({ id: item.id, name: item.name, qty: 0, min: 0 }))].slice(0, 6).map((item) => <li key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
            <span className="truncate">{item.name}</span>
            {item.qty === 0 ? <Badge tone="danger">خلص</Badge> : <Badge tone="warning">{item.qty} / {item.min}</Badge>}
          </li>)}
          {!stock.lowStock.length && !stock.outOfStock.length && <li className="px-4 py-6 text-center text-sm text-black/50">كل الأصناف فوق الحد الأدنى.</li>}
        </ul>
      </div>
    </section>

    <section className="grid gap-4 xl:grid-cols-2">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="section-title">آخر الفواتير</h3>
          <Link className="btn-ghost btn-sm" href="/admin?view=sales">كل المبيعات</Link>
        </div>
        <Table columns={['الفاتورة', 'العميل', 'الدفع', 'الإجمالي', 'الحالة', 'التاريخ']}
          rows={recentSales.map((row) => [
            <bdi dir="ltr" className="font-semibold">{row.no}</bdi>,
            row.customer ?? 'عميل نقدي',
            paymentLabel[row.payment] ?? row.payment,
            <span className="num font-semibold">{money(row.total)}</span>,
            row.status === 'Unpaid' ? <Badge tone="warning">آجل غير مدفوع</Badge> : row.status === 'Refunded' ? <Badge tone="info">مرتجعة</Badge> : <Badge tone="success">مدفوعة</Badge>,
            row.at.slice(0, 10),
          ])} />
      </div>
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="section-title">آخر المشتريات</h3>
          <Link className="btn-ghost btn-sm" href="/admin?view=purchases">كل المشتريات</Link>
        </div>
        <Table columns={['طلب الشراء', 'المورد', 'الإجمالي', 'الحالة', 'التاريخ']}
          rows={recentPurchases.map((row) => [
            <bdi dir="ltr" className="font-semibold">{row.no}</bdi>,
            row.supplier ?? 'مش محدد',
            <span className="num">{money(row.total)}</span>,
            row.status === 'Received' ? <Badge tone="success">اتستلم</Badge>
              : row.status === 'Partially received' ? <Badge tone="warning">استلام جزئي</Badge>
              : <Badge tone="neutral">قيد الانتظار</Badge>,
            row.at.slice(0, 10),
          ])} />
      </div>
    </section>
  </div>;
}
export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const params: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value) params[key] = value;
  }
  const view = (Object.keys(views).find((value) => value === params.view) ?? 'dashboard') as View;
  const staff = await currentStaff();
  if (!staff) return <main className="grid min-h-screen place-items-center bg-page px-4 py-10">
    <div className="w-full max-w-sm">
      <div className="mb-6 flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-card bg-brand-600 text-lg font-bold text-white">ص</span>
        <div>
          <p className="text-base font-bold leading-tight">صيدلية النموذج</p>
          <p className="text-xs text-black/50">لوحة الإدارة</p>
        </div>
      </div>
      <div className="card p-6">
        <h1 className="text-lg font-bold">تسجيل الدخول</h1>
        <p className="mt-1 text-sm text-black/55">استخدم حساب الموظف المصرّح به.</p>
        <div className="mt-5"><LoginForm /></div>
      </div>
      <p className="mt-4 text-center text-xs text-black/40">بيانات تجريبية · <Link className="underline" href="/">الرجوع للمتجر</Link></p>
    </div>
  </main>;
  return <Shell staff={{ name: staff.name, email: staff.email, role: staff.role }} view={view}>
    <AdminView view={view} staff={staff} customerId={params.customer} params={params} />
  </Shell>;
}
