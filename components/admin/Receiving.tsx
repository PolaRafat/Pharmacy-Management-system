'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const ERROR_TEXT: Record<string, string> = {
  exceeds: 'الكمية أكبر من المتبقي في الطلب.',
  conflict: 'التسليم ده اتسجّل قبل كده.',
  bad_status: 'طلب الشراء مش في حالة تسمح بالاستلام.',
  bad_quantity: 'الكمية غير صحيحة.',
  bad_date: 'تاريخ الصلاحية غير صحيح.',
  bad_batch: 'رقم الدفعة غير صحيح.',
  not_found: 'طلب الشراء مش موجود.',
  forbidden: 'الحساب ده مش مسموح له بالاستلام.',
};

const message = (code: string | undefined): string => (code && ERROR_TEXT[code]) || 'مش قادر أسجّل الاستلام دلوقتي.';

export interface ReceivingItem {
  id: string;
  name: string;
  ordered: number;
  received: number;
  remaining: number;
  cost: number;
  batchNumber: string | null;
  expiryDate: string | null;
}

/** Records one delivery against a purchase. Several deliveries are allowed. */
export function ReceiveDelivery({ purchaseId, purchaseNo, items }: { purchaseId: string; purchaseNo: string; items: ReceivingItem[] }) {
  const router = useRouter();
  const outstanding = items.filter((item) => item.remaining > 0);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Record<string, { qty: string; batchNumber: string; expiryDate: string; unitCost: string }>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const rowFor = (item: ReceivingItem) => rows[item.id] ?? {
    qty: String(item.remaining), batchNumber: item.batchNumber ?? '', expiryDate: item.expiryDate ?? '', unitCost: String(item.cost),
  };
  const chosen = outstanding.filter((item) => {
    const row = rows[item.id] ?? { qty: String(item.remaining) };
    return Number(row.qty) > 0;
  });

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch(`/api/admin/purchases/${encodeURIComponent(purchaseId)}/receipts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          reference: reference || null,
          note: note || null,
          lines: chosen.map((item) => {
            const row = rowFor(item);
            return {
              purchaseItemId: item.id,
              qty: Number(row.qty),
              batchNumber: row.batchNumber,
              expiryDate: row.expiryDate,
              unitCost: Number(row.unitCost),
            };
          }),
        }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(message(problem.error));
        return;
      }
      const result: { receipt: { no: string; status: string; total: number } } = await response.json();
      setFeedback(`اتسجّل التسليم ${result.receipt.no} بقيمة ${result.receipt.total.toLocaleString('en-EG')} ج.م. حالة الطلب: ${result.receipt.status === 'Received' ? 'اتستلم بالكامل' : 'استلام جزئي'}.`);
      setRows({}); setReference(''); setNote('');
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  if (!outstanding.length) return <p className="card p-4 text-sm text-black/60">طلب الشراء ده اتستلم بالكامل.</p>;
  return <div className="card space-y-4 p-5">
    <h3 className="font-bold">تسجيل استلام على {purchaseNo}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <label><span className="label">مرجع التسليم / فاتورة المورد (اختياري)</span>
        <input className="input" maxLength={80} dir="ltr" value={reference} onChange={(event) => setReference(event.target.value)} /></label>
      <label><span className="label">ملاحظات</span><input className="input" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} /></label>
    </div>
    <div className="overflow-x-auto"><table className="w-full text-right text-sm">
      <thead className="border-b bg-brand-50"><tr>
        <th className="px-3 py-2">الصنف</th><th className="px-3 py-2">المطلوب</th><th className="px-3 py-2">المستلم</th>
        <th className="px-3 py-2">المتبقي</th><th className="px-3 py-2">كمية التسليم</th><th className="px-3 py-2">رقم الدفعة</th>
        <th className="px-3 py-2">الصلاحية</th><th className="px-3 py-2">سعر الوحدة</th>
      </tr></thead>
      <tbody className="divide-y">{outstanding.map((item) => {
        const row = rowFor(item);
        const set = (patch: Partial<typeof row>) => setRows((current) => ({ ...current, [item.id]: { ...row, ...patch } }));
        return <tr key={item.id}>
          <td className="px-3 py-2">{item.name}</td>
          <td className="px-3 py-2">{item.ordered}</td>
          <td className="px-3 py-2">{item.received}</td>
          <td className="px-3 py-2">{item.remaining}</td>
          <td className="px-3 py-2"><input className="input w-20" type="number" min={0} max={item.remaining} dir="ltr" value={row.qty} onChange={(event) => set({ qty: event.target.value })} /></td>
          <td className="px-3 py-2"><input className="input w-28" maxLength={40} dir="ltr" value={row.batchNumber} onChange={(event) => set({ batchNumber: event.target.value })} /></td>
          <td className="px-3 py-2"><input className="input w-36" type="date" dir="ltr" value={row.expiryDate} onChange={(event) => set({ expiryDate: event.target.value })} /></td>
          <td className="px-3 py-2"><input className="input w-24" type="number" min={0} step="0.01" dir="ltr" value={row.unitCost} onChange={(event) => set({ unitCost: event.target.value })} /></td>
        </tr>;
      })}</tbody>
    </table></div>
    <p className="text-xs text-black/60">المخزون بيتحرك بالكمية المستلمة بس، والدفعة بتتسجّل بتاريخ صلاحيتها. نفس المرجع ما ينفعش يتسجّل مرتين على نفس الطلب.</p>
    <button type="button" className="btn-primary" disabled={busy || chosen.length === 0} onClick={() => void submit()}>{busy ? 'جاري التسجيل…' : 'سجّل التسليم'}</button>
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
  </div>;
}
