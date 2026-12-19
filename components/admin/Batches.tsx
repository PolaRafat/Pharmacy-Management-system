'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** Removes damaged, expired or lost stock from one batch, with a required reason. */
export function WriteOffBatch({ batchId, available }: { batchId: string; available: number }) {
  const router = useRouter();
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    try {
      const response = await fetch(`/api/admin/batches/${encodeURIComponent(batchId)}/write-off`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ qty: Number(qty), reason }),
      });
      if (!response.ok) {
        const problem: { error?: string } = await response.json().catch(() => ({}));
        setFeedback(problem.error === 'reason_required' ? 'اكتب سبب الإخراج (٣ حروف على الأقل).'
          : problem.error === 'insufficient_stock' ? 'الكمية أكبر من المتبقي في الدفعة.'
          : 'مش قادر أسجّل الإخراج دلوقتي.');
        return;
      }
      const result: { remaining: number } = await response.json();
      setFeedback(`اتسجّل الإخراج. المتبقي في الدفعة: ${result.remaining}.`);
      setQty('');
      setReason('');
      router.refresh();
    } catch { setFeedback('الاتصال مش متاح. جرّب تاني.'); }
    finally { setBusy(false); }
  }

  return <details className="card p-4">
    <summary className="cursor-pointer font-semibold text-red-800">إخراج كمية (تالف / منتهي / فاقد)</summary>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label><span className="label">الكمية (المتبقي {available})</span><input className="input" type="number" min={1} max={available} dir="ltr" value={qty} onChange={(event) => setQty(event.target.value)} /></label>
      <label><span className="label">السبب (مطلوب)</span><input className="input" maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="مثال: منتهي الصلاحية، تلف، فاقد" /></label>
    </div>
    <p className="mt-2 text-xs text-black/60">الكمية بتتسجّل في حركة المخزون باسمك، والدفعة وتاريخها بيفضلوا محفوظين.</p>
    <button type="button" className="btn-primary mt-3" disabled={busy || !qty || Number(qty) < 1 || Number(qty) > available || reason.trim().length < 3} onClick={() => void submit()}>
      {busy ? 'جاري التسجيل…' : 'سجّل الإخراج'}
    </button>
    {feedback && <p role="status" className="mt-2 text-sm">{feedback}</p>}
  </details>;
}
