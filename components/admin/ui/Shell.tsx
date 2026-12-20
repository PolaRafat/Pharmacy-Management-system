'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { NAV, locate } from './nav';
import { IconClose, IconMenu } from './icons';

interface Staff {
  name: string;
  email: string;
  role: string;
}

const ROLE_LABEL: Record<string, string> = { Owner: 'صاحب الحساب', Pharmacist: 'صيدلي', Cashier: 'كاشير', Inventory: 'مخازن', Viewer: 'مراجع (قراءة فقط)' };

/** The admin frame: grouped sidebar, compact header, and the page content beside them. */
export function Shell({ staff, view, children }: { staff: Staff; view: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const here = locate(view);

  async function signOut(): Promise<void> {
    await fetch('/api/admin/logout', { method: 'POST' });
    router.push('/admin');
    router.refresh();
  }

  const sidebar = <nav className="flex h-full flex-col gap-1 overflow-y-auto p-3" aria-label="أقسام الإدارة">
    {NAV.map((group) => <div key={group.title}>
      <p className="nav-group-title">{group.title}</p>
      {group.items.map((item) => {
        const Icon = item.icon;
        const active = item.view === view;
        return <Link
          key={item.view}
          href={`/admin?view=${item.view}`}
          aria-current={active ? 'page' : undefined}
          className={active ? 'nav-link nav-link-active' : 'nav-link'}
          onClick={() => setOpen(false)}
        >
          <Icon className={active ? 'text-brand-700' : 'text-black/40'} />
          <span>{item.label}</span>
        </Link>;
      })}
    </div>)}
  </nav>;

  return <div className="min-h-screen bg-page">
    {/* Desktop sidebar */}
    <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-line bg-white lg:block">
      <div className="flex h-16 items-center gap-2.5 border-b border-line px-5">
        <span className="grid h-9 w-9 place-items-center rounded-control bg-brand-600 text-sm font-bold text-white">ص</span>
        <div>
          <p className="text-sm font-bold leading-tight">صيدلية النموذج</p>
          <p className="text-[11px] text-black/50">لوحة الإدارة</p>
        </div>
      </div>
      {sidebar}
      <div className="border-t border-line p-3">
        <p className="px-2 text-[11px] text-black/45">بيانات تجريبية</p>
      </div>
    </aside>

    {/* Mobile drawer */}
    {open && <div className="fixed inset-0 z-40 lg:hidden">
      <button type="button" aria-label="إغلاق القائمة" className="absolute inset-0 bg-ink/40" onClick={() => setOpen(false)} />
      <aside className="absolute inset-y-0 start-0 w-72 bg-white shadow-pop">
        <div className="flex h-16 items-center justify-between border-b border-line px-4">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-control bg-brand-600 text-xs font-bold text-white">ص</span>
            <p className="text-sm font-bold">لوحة الإدارة</p>
          </div>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setOpen(false)}><IconClose /></button>
        </div>
        {sidebar}
      </aside>
    </div>}

    <div className="lg:ps-64">
      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6">
        <button type="button" className="btn-secondary btn-sm lg:hidden" aria-label="فتح القائمة" onClick={() => setOpen(true)}><IconMenu /></button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-black/45">لوحة الإدارة / {here.group}</p>
          <h1 className="truncate text-base font-bold sm:text-lg">{here.label}</h1>
        </div>
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-control px-2 py-1.5 hover:bg-black/[0.04]">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-800">
              {staff.name.trim().charAt(0)}
            </span>
            <span className="hidden text-right sm:block">
              <span className="block text-xs font-semibold leading-tight">{staff.name}</span>
              <span className="block text-[11px] text-black/50">{ROLE_LABEL[staff.role] ?? staff.role}</span>
            </span>
          </summary>
          <div className="absolute end-0 top-full z-30 mt-2 w-56 rounded-card border border-line bg-white p-2 shadow-pop">
            <p className="px-2 py-1.5 text-xs text-black/50" dir="ltr">{staff.email}</p>
            <Link href="/admin?view=account" className="nav-link">بيانات الدخول</Link>
            <Link href="/" className="nav-link">المتجر</Link>
            <button type="button" className="nav-link w-full text-danger-700 hover:bg-danger-50" onClick={() => void signOut()}>تسجيل الخروج</button>
          </div>
        </details>
      </header>
      <main className="mx-auto w-full max-w-[1400px] px-4 py-5 sm:px-6 sm:py-6">{children}</main>
    </div>
  </div>;
}
