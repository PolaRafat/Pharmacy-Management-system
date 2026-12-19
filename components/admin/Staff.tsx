'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const ROLES = [
  { value: 'Owner', label: 'صاحب الحساب' },
  { value: 'Pharmacist', label: 'صيدلي' },
  { value: 'Cashier', label: 'كاشير' },
  { value: 'Inventory', label: 'مخازن' },
] as const;

const ERROR_TEXT: Record<string, string> = {
  bad_fields: 'البيانات غير مكتملة أو غير صحيحة.',
  bad_password: 'كلمة المرور لازم ١٠ حروف على الأقل وفيها حروف وأرقام.',
  conflict: 'الإيميل مستخدم بالفعل، أو الحساب ده آخر صاحب حساب نشط.',
  forbidden: 'مش مسموح لك تغيّر صلاحيتك أو توقف حسابك.',
  not_found: 'الموظف مش موجود.',
  unauthorized: 'الجلسة انتهت، سجّل الدخول تاني.',
};

const message = (code: string | undefined): string => (code && ERROR_TEXT[code]) || 'مش قادر أنفّذ العملية دلوقتي.';

interface StaffRecord {
  id: number;
  name: string;
  nameAr: string | null;
  email: string;
  role: string;
  active: boolean;
}

async function send(path: string, method: string, payload: unknown): Promise<{ ok: boolean; code?: string }> {
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (response.ok) return { ok: true };
  const problem: { error?: string } = await response.json().catch(() => ({}));
  return { ok: false, code: problem.error };
}

/** Adds an employee. The password is typed here and never read back. */
export function AddStaff() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', nameAr: '', email: '', role: 'Cashier', password: '' });
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [done, setDone] = useState('');

  async function submit(): Promise<void> {
    setBusy(true);
    setFeedback('');
    const result = await send('/api/admin/staff', 'POST', form);
    if (!result.ok) setFeedback(message(result.code));
    else {
      setDone(`اتضاف ${form.name}.`);
      setForm({ name: '', nameAr: '', email: '', role: 'Cashier', password: '' });
      setOpen(false);
      router.refresh();
    }
    setBusy(false);
  }

  if (!open) return <div className="space-y-2">
    <button type="button" className="btn-primary" onClick={() => { setDone(''); setOpen(true); }}>إضافة موظف</button>
    {done && <p role="status" className="text-sm text-green-800">{done}</p>}
  </div>;

  return <div className="card space-y-3 p-5">
    <h3 className="font-bold">موظف جديد</h3>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label><span className="label">الاسم</span><input className="input" maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
      <label><span className="label">الاسم بالعربي (اختياري)</span><input className="input" maxLength={80} value={form.nameAr} onChange={(event) => setForm({ ...form, nameAr: event.target.value })} /></label>
      <label><span className="label">الإيميل</span><input className="input" dir="ltr" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
      <label><span className="label">الصلاحية</span><select className="input" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
        {ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
      </select></label>
      <label><span className="label">كلمة مرور مبدئية</span><input className="input" type="password" dir="ltr" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></label>
    </div>
    <p className="text-xs text-black/60">كلمة المرور بتتخزن مشفّرة ومش بتظهر تاني. ١٠ حروف على الأقل وفيها حروف وأرقام.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-primary" disabled={busy || form.name.trim().length < 2 || !form.email || form.password.length < 10} onClick={() => void submit()}>{busy ? 'جاري الإضافة…' : 'أضف الموظف'}</button>
      <button type="button" className="btn-ghost" disabled={busy} onClick={() => { setOpen(false); setFeedback(''); }}>إلغاء</button>
    </div>
    {feedback && <p role="status" className="text-sm text-red-800">{feedback}</p>}
  </div>;
}

/** Edits one employee, or stops and starts their account. */
export function StaffActions({ record, self }: { record: StaffRecord; self: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState({ name: record.name, nameAr: record.nameAr ?? '', email: record.email, role: record.role });
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [confirming, setConfirming] = useState(false);

  async function save(patch: Record<string, unknown>, after: string): Promise<void> {
    setBusy(true);
    setFeedback('');
    const result = await send(`/api/admin/staff/${record.id}`, 'PATCH', patch);
    if (!result.ok) setFeedback(message(result.code));
    else { setFeedback(after); router.refresh(); }
    setBusy(false);
  }

  async function changePassword(): Promise<void> {
    setBusy(true);
    setFeedback('');
    const result = await send(`/api/admin/staff/${record.id}/password`, 'POST', { password });
    if (!result.ok) setFeedback(message(result.code));
    else { setFeedback('اتغيّرت كلمة المرور. قولها للموظف بطريقة آمنة.'); setPassword(''); }
    setBusy(false);
  }

  return <details className="min-w-[16rem]">
    <summary className="cursor-pointer text-sm text-brand-800 underline">تعديل</summary>
    <div className="mt-3 space-y-3">
      <div className="grid gap-2">
        <label><span className="label">الاسم</span><input className="input" maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label><span className="label">الاسم بالعربي</span><input className="input" maxLength={80} value={form.nameAr} onChange={(event) => setForm({ ...form, nameAr: event.target.value })} /></label>
        <label><span className="label">الإيميل</span><input className="input" dir="ltr" maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
        <label><span className="label">الصلاحية</span>
          <select className="input" value={form.role} disabled={self} onChange={(event) => setForm({ ...form, role: event.target.value })}>
            {ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
          </select>
        </label>
        {self && <p className="text-xs text-black/60">مش مسموح تغيّر صلاحيتك بنفسك.</p>}
      </div>
      <button type="button" className="btn-primary" disabled={busy} onClick={() => void save(
        { name: form.name, nameAr: form.nameAr, email: form.email, ...(self ? {} : { role: form.role }) }, 'اتحفظت البيانات.')}>
        {busy ? 'جاري الحفظ…' : 'حفظ'}
      </button>

      <div className="border-t pt-3">
        <label><span className="label">كلمة مرور جديدة</span>
          <input className="input" type="password" dir="ltr" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button type="button" className="btn-ghost mt-2" disabled={busy || password.length < 10} onClick={() => void changePassword()}>غيّر كلمة المرور</button>
      </div>

      <div className="border-t pt-3">
        {record.active ? (
          confirming ? <div className="space-y-2">
            <p className="text-xs">إيقاف حساب {record.name} معناه إنه مش هيقدر يسجّل دخول. متأكد؟</p>
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={busy || self} onClick={() => void save({ active: false }, 'اتوقف الحساب.')}>أيوه، أوقفه</button>
              <button type="button" className="btn-ghost" onClick={() => setConfirming(false)}>رجوع</button>
            </div>
          </div> : <button type="button" className="btn-ghost" disabled={self} onClick={() => setConfirming(true)}>إيقاف الحساب</button>
        ) : <button type="button" className="btn-primary" disabled={busy} onClick={() => void save({ active: true }, 'اتفعّل الحساب.')}>تفعيل الحساب</button>}
        {self && <p className="mt-2 text-xs text-black/60">مش مسموح توقف حسابك بنفسك.</p>}
      </div>
      {feedback && <p role="status" className="text-sm">{feedback}</p>}
    </div>
  </details>;
}
