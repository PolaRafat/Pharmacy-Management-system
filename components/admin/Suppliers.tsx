'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const ERROR_TEXT: Record<string, string> = {
  exceeds: 'المبلغ أكبر من المتبقي.',
  bad_amount: 'المبلغ غير صحيح.',
  bad_reason: 'اختار طريقة الدفع.',
  not_found: 'المورد أو طلب الشراء مش موجود.',
  conflict: 'فيه عملية مسجّلة بنفس المرجع.',
  bad_status: 'الحالة مش بتسمح بالعملية.',
  forbidden: 'الحساب ده مش مسموح له بالعملية.',
  insufficient_stock: 'المخزون في الدفعة مش كافي.',
  bad_quantity: 'الكمية غير صحيحة.',
};

const message = (code: string | undefined): string => (code && ERROR_TEXT[code]) || 'مش قادر أنفّذ العملية دلوقتي.';

const money = (amount: number): string => `${amount.toLocaleString('en-EG')} ج.م`;

/** Records money paid to a supplier, optionally against one purchase. */
export function SupplierPaymentForm({ supplierId, outstanding }: { supplierId: string; outstanding: { id: string; no: string; remaining: number }[] }) {
  const router = useRouter();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [purchaseId, setPurchaseId] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch(`/api/admin/suppliers/${encodeURIComponent(supplierId)}/payments`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          amount: Number(amount), method,
          purchaseId: purchaseId || null,
          reference: reference || null,
          notes: notes || null,
        }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(message(problem.error));
        return;
      }
      const result: { payment: { no: string; amount: number } } = await response.json();
      setFeedback(`اتسجّل الدفع ${result.payment.no} بمبلغ ${money(result.payment.amount)}.`);
      setAmount(''); setReference(''); setNotes(''); setPurchaseId('');
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  return <div className="card space-y-3 p-5">
    <h3 className="font-bold">تسجيل دفعة للمورد</h3>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label><span className="label">المبلغ</span><input className="input" type="number" min={0} step="0.01" dir="ltr" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label><span className="label">الطريقة</span><select className="input" value={method} onChange={(event) => setMethod(event.target.value)}>
        <option value="Cash">كاش</option><option value="Bank transfer">تحويل بنكي</option><option value="Card">بطاقة</option><option value="Other">أخرى</option>
      </select></label>
      <label><span className="label">طلب الشراء (اختياري)</span><select className="input" value={purchaseId} onChange={(event) => setPurchaseId(event.target.value)}>
        <option value="">دفعة عامة على الحساب</option>
        {outstanding.map((purchase) => <option key={purchase.id} value={purchase.id}>{purchase.no} · متبقي {money(purchase.remaining)}</option>)}
      </select></label>
      <label><span className="label">مرجع الدفع (اختياري)</span><input className="input" maxLength={80} dir="ltr" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="رقم التحويل أو الإيصال" /></label>
      <label><span className="label">ملاحظات</span><input className="input" maxLength={200} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    </div>
    <p className="text-xs text-black/60">الدفعة المرتبطة بطلب شراء ما ينفعش تزيد عن المتبقي عليه. نفس المرجع ما بيتسجّلش مرتين لنفس المورد.</p>
    <button type="button" className="btn-primary" disabled={busy || !(Number(amount) > 0)} onClick={() => void submit()}>{busy ? 'جاري التسجيل…' : 'سجّل الدفعة'}</button>
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
  </div>;
}

interface PurchaseReturnItem {
  id: string;
  name: string;
  returnable: number;
  unitCost: number;
  batches: { batchId: string; batchNumber: string; qty: number }[];
}

/** Returns received stock to the supplier against the original purchase. */
export function PurchaseReturnForm({ purchase, reasons }: {
  purchase: { id: string; no: string; supplierName: string | null; items: PurchaseReturnItem[] };
  reasons: string[];
}) {
  const router = useRouter();
  const [reason, setReason] = useState(reasons[0] ?? 'other');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const chosen = purchase.items.filter((item) => Number(rows[item.id] ?? 0) > 0);

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch('/api/admin/purchase-returns', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          purchaseId: purchase.id,
          reasonCode: reason,
          notes: notes || null,
          lines: chosen.map((item) => ({ purchaseItemId: item.id, qty: Number(rows[item.id]) })),
        }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(message(problem.error));
        return;
      }
      const result: { return: { no: string; total: number } } = await response.json();
      setFeedback(`اتسجّل مرتجع المورد ${result.return.no} برصيد ${money(result.return.total)}.`);
      setRows({}); setNotes('');
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  const available = purchase.items.filter((item) => item.returnable > 0);
  if (!available.length) return <p className="card p-4 text-sm text-black/60">مفيش كميات متاحة للإرجاع على طلب الشراء ده.</p>;
  return <div className="card space-y-3 p-5">
    <h3 className="font-bold">مرتجع للمورد على {purchase.no}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <label><span className="label">سبب الإرجاع</span><select className="input" value={reason} onChange={(event) => setReason(event.target.value)}>
        {reasons.map((value) => <option key={value} value={value}>{value === 'damaged' ? 'تالف' : value === 'expired' ? 'منتهي' : value === 'wrong_item' ? 'صنف غلط' : value === 'quality' ? 'مشكلة جودة' : 'سبب آخر'}</option>)}
      </select></label>
      <label><span className="label">ملاحظات</span><input className="input" maxLength={200} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    </div>
    <div className="overflow-x-auto"><table className="w-full text-right text-sm">
      <thead className="border-b bg-brand-50"><tr><th className="px-3 py-2">الصنف</th><th className="px-3 py-2">المتاح للإرجاع</th><th className="px-3 py-2">سعر الشراء</th><th className="px-3 py-2">الدفعات</th><th className="px-3 py-2">الكمية</th></tr></thead>
      <tbody className="divide-y">{purchase.items.map((item) => <tr key={item.id}>
        <td className="px-3 py-2">{item.name}</td>
        <td className="px-3 py-2">{item.returnable}</td>
        <td className="px-3 py-2">{money(item.unitCost)}</td>
        <td className="px-3 py-2 text-xs text-black/60">{item.batches.map((batch) => `${batch.batchNumber} (${batch.qty})`).join(' · ') || '—'}</td>
        <td className="px-3 py-2"><input className="input w-20" type="number" min={0} max={item.returnable} dir="ltr" disabled={item.returnable === 0}
          value={rows[item.id] ?? ''} onChange={(event) => setRows((current) => ({ ...current, [item.id]: event.target.value }))} /></td>
      </tr>)}</tbody>
    </table></div>
    <p className="text-xs text-black/60">الكمية بتخرج من نفس الدفعة اللي وصلت فيها، ورصيد المورد بينقص بقيمتها. طلب الشراء الأصلي وسجله بيفضلوا زي ما هم.</p>
    <button type="button" className="btn-primary" disabled={busy || chosen.length === 0} onClick={() => void submit()}>{busy ? 'جاري التسجيل…' : 'سجّل المرتجع'}</button>
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
  </div>;
}
