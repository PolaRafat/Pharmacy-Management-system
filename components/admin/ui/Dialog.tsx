'use client';

import { useEffect, useRef } from 'react';

/** A real modal for a focused decision, closed by Escape or the backdrop. */
export function Dialog({ open, title, onClose, children, footer }: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  return <dialog
    ref={ref}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === ref.current) onClose(); }}
    className="w-[min(32rem,calc(100vw-2rem))] rounded-card border border-line bg-white p-0 shadow-pop backdrop:bg-ink/40"
  >
    <div className="border-b border-line px-5 py-3">
      <h3 className="text-base font-bold">{title}</h3>
    </div>
    <div className="px-5 py-4 text-sm">{children}</div>
    {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
  </dialog>;
}
