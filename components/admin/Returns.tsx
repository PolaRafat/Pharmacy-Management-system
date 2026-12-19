'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export const REASON_LABELS: Record<string, string> = {
  changed_mind: 'غيّر رأيه',
  wrong_product: 'صنف غلط',
  damaged: 'تالف',
  expired: 'منتهي الصلاحية',
  quality: 'مشكلة جودة',
  wrong_item: 'صنف غلط من المورد',
  other: 'سبب آخر',
};

const DISPOSITION_LABELS: Record<string, string> = {
  resellable: 'يرجع للمخزون',
  damaged: 'تالف (مش للبيع)',
  expired: 'منتهي (مش للبيع)',
  quarantined: 'حجر لحين المراجعة',
};

const ERROR_TEXT: Record<string, string> = {
  exceeds: 'الكمية أكبر من المسموح.',
  bad_quantity: 'الكمية غير صحيحة.',
  bad_reason: 'اختار السبب.',
  not_found: 'الفاتورة أو الصنف مش موجود.',
  conflict: 'العملية اتسجلت قبل كده.',
  bad_status: 'الفاتورة أو الدفعة حالتها مش بتسمح بالعملية.',
  nothing_refundable: 'مفيش مبلغ قابل للاسترداد.',
  forbidden: 'الحساب ده مش مسموح له بالعملية.',
  insufficient_stock: 'المخزون مش كافي في الدفعة.',
};

const message = (code: string | undefined): string => (code && ERROR_TEXT[code]) || 'مش قادر أنفّذ العملية دلوقتي.';

interface ReturnableItem {
  id: string;
  name: string;
  qty: number;
  price: number;
  returnableQty: number;
  allocations: { batchId: string; batchNumber: string; expiryDate: string | null; sold: number; remaining: number }[];
}

/** Creates a sales return from one invoice, with a disposition for every line. */
export function CreateReturn({ invoice, reasons }: { invoice: { id: string; no: string; items: ReturnableItem[] }; reasons: string[] }) {
  const router = useRouter();
  const [reason, setReason] = useState(reasons[0] ?? 'other');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<Record<string, { qty: string; disposition: string; batchId: string }>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [done, setDone] = useState('');

  const chosen = invoice.items.flatMap((item) => {
    const row = rows[item.id];
    return row && Number(row.qty) > 0 ? [{ item, row }] : [];
  });

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch('/api/admin/returns', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          invoiceId: invoice.id,
          reasonCode: reason,
          notes: notes || null,
          lines: chosen.map(({ item, row }) => ({
            invoiceItemId: item.id,
            qty: Number(row.qty),
            disposition: row.disposition,
            ...(row.batchId ? { allocations: [{ batchId: row.batchId, qty: Number(row.qty), disposition: row.disposition }] } : {}),
          })),
        }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(message(problem.error));
        return;
      }
      const result: { return: { no: string; total: number } } = await response.json();
      setDone(`اتسجّل المرتجع ${result.return.no} بمبلغ ${result.return.total.toLocaleString('en-EG')} ج.م.`);
      setRows({});
      setNotes('');
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  return <div className="card space-y-4 p-5">
    <h3 className="font-bold">تسجيل مرتجع على الفاتورة {invoice.no}</h3>
    <div className="grid gap-3 sm:grid-cols-2">
      <label><span className="label">سبب المرتجع</span>
        <select className="input" value={reason} onChange={(event) => setReason(event.target.value)}>
          {reasons.map((value) => <option key={value} value={value}>{REASON_LABELS[value] ?? value}</option>)}
        </select></label>
      <label><span className="label">ملاحظات (اختياري)</span>
        <input className="input" maxLength={200} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    </div>
    <div className="overflow-x-auto"><table className="w-full text-right text-sm">
      <thead className="border-b bg-brand-50"><tr>
        <th className="px-3 py-2">الصنف</th><th className="px-3 py-2">المباع</th><th className="px-3 py-2">المتاح للإرجاع</th>
        <th className="px-3 py-2">الكمية</th><th className="px-3 py-2">مصير الكمية</th><th className="px-3 py-2">الدفعة</th>
      </tr></thead>
      <tbody className="divide-y">{invoice.items.map((item) => {
        const row = rows[item.id] ?? { qty: '', disposition: 'resellable', batchId: '' };
        const set = (patch: Partial<typeof row>) => setRows((current) => ({ ...current, [item.id]: { ...row, ...patch } }));
        return <tr key={item.id}>
          <td className="px-3 py-2">{item.name}</td>
          <td className="px-3 py-2">{item.qty}</td>
          <td className="px-3 py-2">{item.returnableQty}</td>
          <td className="px-3 py-2"><input className="input w-20" type="number" min={0} max={item.returnableQty} dir="ltr"
            disabled={item.returnableQty === 0} value={row.qty} onChange={(event) => set({ qty: event.target.value })} /></td>
          <td className="px-3 py-2"><select className="input" disabled={item.returnableQty === 0} value={row.disposition}
            onChange={(event) => set({ disposition: event.target.value })}>
            {Object.entries(DISPOSITION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></td>
          <td className="px-3 py-2">{item.allocations.length > 1
            ? <select className="input" value={row.batchId} onChange={(event) => set({ batchId: event.target.value })}>
                <option value="">توزيع تلقائي</option>
                {item.allocations.map((batch) => <option key={batch.batchId} value={batch.batchId}>{batch.batchNumber}</option>)}
              </select>
            : <span className="text-xs text-black/60">{item.allocations[0]?.batchNumber ?? '—'}</span>}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <p className="text-xs text-black/60">الكمية القابلة للإرجاع بتتحسب بعد أي مرتجع سابق. الكمية التالفة أو المنتهية أو المحجورة مش بترجع للمخزون القابل للبيع.</p>
    <button type="button" className="btn-primary" disabled={busy || chosen.length === 0} onClick={() => void submit()}>
      {busy ? 'جاري التسجيل…' : 'سجّل المرتجع'}
    </button>
    {feedback && <p role="status" className="text-sm text-red-800">{feedback}</p>}
    {done && <p role="status" className="text-sm text-green-800">{done}</p>}
  </div>;
}

/** Records a refund against a return. It stays Pending until someone confirms the money moved. */
export function RefundForm({ returnId, max }: { returnId: string; max: number }) {
  const router = useRouter();
  const [amount, setAmount] = useState(max > 0 ? String(max) : '');
  const [method, setMethod] = useState('Cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch('/api/admin/refunds', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ returnId, amount: Number(amount), method, note: note || null }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(message(problem.error));
        return;
      }
      const result: { refund: { no: string } } = await response.json();
      setFeedback(`اتسجّل استرداد ${result.refund.no} كطلب معلّق. أكّده بعد ما المبلغ يترجّع فعليًا.`);
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  if (max <= 0) return <p className="card p-4 text-sm text-black/60">مفيش مبلغ متبقّي قابل للاسترداد على المرتجع ده.</p>;
  return <div className="card space-y-3 p-5">
    <h3 className="font-bold">تسجيل استرداد</h3>
    <div className="grid gap-3 sm:grid-cols-3">
      <label><span className="label">المبلغ (الحد {max.toLocaleString('en-EG')} ج.م)</span>
        <input className="input" type="number" min={0} max={max} step="0.01" dir="ltr" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label><span className="label">الطريقة</span>
        <select className="input" value={method} onChange={(event) => setMethod(event.target.value)}>
          <option value="Cash">كاش</option><option value="Card">بطاقة</option><option value="Wallet">محفظة</option>
        </select></label>
      <label><span className="label">ملاحظات</span>
        <input className="input" maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} /></label>
    </div>
    <p className="text-xs text-black/60">التسجيل ده بيوصف عملية ردّ نقدية يدوية. مفيش مزوّد دفع مربوط، فالمبلغ بيتسجّل معلّق لحد ما موظف يأكد إنه اترجّع فعلًا.</p>
    <button type="button" className="btn-primary" disabled={busy || !(Number(amount) > 0)} onClick={() => void submit()}>{busy ? 'جاري التسجيل…' : 'سجّل الاسترداد'}</button>
    {feedback && <p role="status" className="text-sm">{feedback}</p>}
  </div>;
}

/** Confirms, cancels or fails a pending refund. */
export function RefundActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function act(kind: 'complete' | 'cancel' | 'fail'): Promise<void> {
    setBusy(true);
    setFeedback('');
    const path = kind === 'complete' ? `/api/admin/refunds/${encodeURIComponent(id)}/complete` : `/api/admin/refunds/${encodeURIComponent(id)}/cancel`;
    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(kind === 'fail' ? { status: 'Failed' } : {}),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(message(problem.error));
        return;
      }
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  if (status !== 'Pending') return <span className="text-xs text-black/60">—</span>;
  return <div className="flex flex-wrap gap-2">
    <button type="button" className="btn-primary" disabled={busy} onClick={() => void act('complete')}>تم الاسترداد</button>
    <button type="button" className="btn-ghost" disabled={busy} onClick={() => void act('cancel')}>إلغاء</button>
    <button type="button" className="btn-ghost" disabled={busy} onClick={() => void act('fail')}>فشل</button>
    {feedback && <span role="status" className="text-xs text-red-800">{feedback}</span>}
  </div>;
}

/** Decides what happens to a quarantined returned quantity. */
export function QuarantineDecision({ returnId, allocationId, qty }: { returnId: string; allocationId: string; qty: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function decide(decision: 'restocked' | 'destroyed'): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch(`/api/admin/returns/${encodeURIComponent(returnId)}/quarantine`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ allocationId, decision }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(message(problem.error));
        return;
      }
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  return <div className="flex flex-wrap items-center gap-2">
    <span className="text-xs text-black/60">{qty} وحدة</span>
    <button type="button" className="btn-ghost" disabled={busy} onClick={() => void decide('restocked')}>رجّعها للمخزون</button>
    <button type="button" className="btn-ghost" disabled={busy} onClick={() => void decide('destroyed')}>اتلفها</button>
    {feedback && <span role="status" className="text-xs text-red-800">{feedback}</span>}
  </div>;
}
