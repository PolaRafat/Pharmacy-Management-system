'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MOVEMENT_LABELS, REFERENCE_LABELS } from '@/lib/labels';

interface Movement {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string | null;
  batchNumber: string | null;
  type: string;
  qtyChange: number;
  qtyBefore: number;
  qtyAfter: number;
  referenceType: string | null;
  referenceId: string | null;
  reason: string | null;
  staffName: string | null;
  createdAt: string;
}

interface Page {
  movements: Movement[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
}

const when = (iso: string): string =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Cairo' });

export function StockMovements({ items, reload }: { items: { id: string; name: string }[]; reload: number }) {
  const [medicineId, setMedicineId] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (signal: AbortSignal) => {
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (medicineId) params.set('medicineId', medicineId);
    if (type) params.set('type', type);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const response = await fetch(`/api/admin/inventory/movements?${params}`, { signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error('failed');
    return (await response.json()) as Page;
  }, [medicineId, type, from, to, page]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    load(controller.signal)
      .then((result) => setData(result))
      .catch((problem: unknown) => { if (!(problem instanceof DOMException && problem.name === 'AbortError')) setError('مش قادر أجيب حركة المخزون دلوقتي.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [load, reload]);

  const reset = (): void => { setMedicineId(''); setType(''); setFrom(''); setTo(''); setPage(1); };

  return <section className="card space-y-4 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">حركة المخزون</h3>
      <button type="button" className="btn-ghost text-xs" onClick={reset}>امسح الفلاتر</button>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label><span className="label">الصنف</span><select className="input" value={medicineId} onChange={(event) => { setMedicineId(event.target.value); setPage(1); }}>
        <option value="">كل الأصناف</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label><span className="label">نوع الحركة</span><select className="input" value={type} onChange={(event) => { setType(event.target.value); setPage(1); }}>
        <option value="">كل الحركات</option>{Object.entries(MOVEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label><span className="label">من تاريخ</span><input className="input" type="date" dir="ltr" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} /></label>
      <label><span className="label">إلى تاريخ</span><input className="input" type="date" dir="ltr" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} /></label>
    </div>

    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {!error && loading && !data && <p className="text-sm text-black/60">جاري التحميل…</p>}
    {!error && data && data.movements.length === 0 && <p className="text-sm text-black/60">مفيش حركات مخزون مطابقة.</p>}

    {data && data.movements.length > 0 && <div className="overflow-x-auto">
      <table className="w-full text-right text-sm">
        <thead className="border-b bg-brand-50"><tr>
          {['الصنف', 'الدفعة', 'الحركة', 'التغيير', 'قبل', 'بعد', 'المرجع', 'الموظف', 'التاريخ'].map((column) =>
            <th scope="col" className="whitespace-nowrap px-3 py-2" key={column}>{column}</th>)}
        </tr></thead>
        <tbody className="divide-y">
          {data.movements.map((movement) => <tr key={movement.id}>
            <td className="px-3 py-2">{movement.medicineName}</td>
            <td className="whitespace-nowrap px-3 py-2 text-xs" dir="ltr">{movement.batchNumber ?? '—'}</td>
            <td className="whitespace-nowrap px-3 py-2">{MOVEMENT_LABELS[movement.type] ?? movement.type}</td>
            <td className={`whitespace-nowrap px-3 py-2 font-bold ${movement.qtyChange > 0 ? 'text-green-700' : 'text-red-700'}`} dir="ltr">
              {movement.qtyChange > 0 ? `+${movement.qtyChange}` : movement.qtyChange}
            </td>
            <td className="px-3 py-2" dir="ltr">{movement.qtyBefore}</td>
            <td className="px-3 py-2" dir="ltr">{movement.qtyAfter}</td>
            <td className="px-3 py-2 text-xs text-black/70">
              {movement.referenceType
                ? <span><bdi dir="ltr">{movement.referenceId}</bdi> · {REFERENCE_LABELS[movement.referenceType] ?? movement.referenceType}</span>
                : '—'}
              {movement.reason && <span className="block text-[11px] text-black/50">{movement.reason}</span>}
            </td>
            <td className="whitespace-nowrap px-3 py-2">{movement.staffName ?? '—'}</td>
            <td className="whitespace-nowrap px-3 py-2" dir="ltr">{when(movement.createdAt)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>}

    {data && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-black/60">{data.total} حركة · صفحة {data.page} من {data.pages}</span>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost" disabled={data.page <= 1 || loading} onClick={() => setPage(data.page - 1)}>السابق</button>
        <button type="button" className="btn-ghost" disabled={data.page >= data.pages || loading} onClick={() => setPage(data.page + 1)}>التالي</button>
      </div>
    </div>}
  </section>;
}

interface BatchOption { id: string; batchNumber: string; availableQuantity: number; expiryDate: string | null }

export function AdjustStock({ items, onDone }: { items: { id: string; name: string; qty: number }[]; onDone: () => void }) {
  const router = useRouter();
  const [medicineId, setMedicineId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [newQty, setNewQty] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const current = items.find((item) => item.id === medicineId);
  const currentBatch = batches.find((batch) => batch.id === batchId);
  const recorded = batchId ? currentBatch?.availableQuantity : current?.qty;

  useEffect(() => {
    if (!medicineId) { setBatches([]); setBatchId(''); return; }
    const controller = new AbortController();
    fetch(`/api/admin/batches?medicineId=${encodeURIComponent(medicineId)}&pageSize=100`, { signal: controller.signal, headers: { accept: 'application/json' } })
      .then((response) => (response.ok ? response.json() : { batches: [] }))
      .then((data: { batches?: BatchOption[] }) => setBatches(data.batches ?? []))
      .catch(() => undefined);
    return () => controller.abort();
  }, [medicineId]);

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch('/api/admin/inventory/adjustments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ medicineId, batchId: batchId || undefined, newQty: Number(newQty), reason }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(problem.error === 'reason_required' ? 'اكتب سبب التسوية (٣ حروف على الأقل).'
          : problem.error === 'bad_fields' ? 'راجع الصنف والكمية.'
          : problem.error === 'insufficient_stock' ? 'المخزون المسجّل أقل من كده.'
          : 'مش قادر أسجّل التسوية دلوقتي.');
        return;
      }
      const result: { changed: boolean } = await response.json();
      setFeedback(result.changed ? `اتسجّلت التسوية على ${batchId ? 'الدفعة' : 'إجمالي الصنف'}.` : 'الكمية زي ما هي، مفيش تسوية.');
      setNewQty('');
      setReason('');
      onDone();
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  return <details className="card p-4">
    <summary className="cursor-pointer font-semibold text-brand-800">تسوية مخزون يدوية</summary>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label><span className="label">الصنف</span><select className="input" value={medicineId} onChange={(event) => { setMedicineId(event.target.value); setBatchId(''); }}>
        <option value="">اختار صنف</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.qty}</option>)}
      </select></label>
      <label><span className="label">الدفعة</span><select className="input" value={batchId} onChange={(event) => setBatchId(event.target.value)} disabled={!medicineId}>
        <option value="">إجمالي الصنف</option>
        {batches.map((batch) => <option key={batch.id} value={batch.id}>
          {batch.batchNumber} · {batch.availableQuantity} · {batch.expiryDate ?? 'بدون صلاحية'}
        </option>)}
      </select></label>
      <label><span className="label">الكمية الفعلية بعد الجرد</span><input className="input" type="number" min={0} max={100000} dir="ltr" value={newQty} onChange={(event) => setNewQty(event.target.value)} /></label>
      <label><span className="label">سبب التسوية (مطلوب)</span><input className="input" maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="مثال: جرد شهري، تالف، فرق استلام" /></label>
    </div>
    <p className="mt-2 text-xs text-black/60">
      {recorded === undefined ? 'اختار صنف عشان تشوف المخزون المسجّل.' : `المسجّل حاليًا: ${recorded}.`}
      {' '}تسوية إجمالي الصنف بتضيف دفعة تسوية لو الكمية زادت، أو بتخصم من أقرب دفعة انتهاءً لو قلت.
    </p>
    <button type="button" className="btn-primary mt-3" disabled={busy || !medicineId || newQty === '' || reason.trim().length < 3} onClick={() => void submit()}>
      {busy ? 'جاري التسجيل…' : 'سجّل التسوية'}
    </button>
    {feedback && <p role="status" className="mt-2 text-sm">{feedback}</p>}
  </details>;
}

export function InventoryPanel({ items, adjust }: { items: { id: string; name: string; qty: number }[]; adjust: boolean }) {
  const [reload, setReload] = useState(0);
  return <div className="space-y-4">
    {adjust && <AdjustStock items={items} onDone={() => setReload((value) => value + 1)} />}
    <StockMovements items={items.map((item) => ({ id: item.id, name: item.name }))} reload={reload} />
  </div>;
}
