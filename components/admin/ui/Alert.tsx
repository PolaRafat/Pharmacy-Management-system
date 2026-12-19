type Tone = 'success' | 'danger' | 'warning' | 'info';

const CLASS: Record<Tone, string> = {
  success: 'border-brand-200 bg-brand-50 text-brand-900',
  danger: 'border-danger-200 bg-danger-50 text-danger-800',
  warning: 'border-warning-200 bg-warning-50 text-warning-800',
  info: 'border-info-200 bg-info-50 text-info-800',
};

/** Inline feedback for a form or an action. */
export function Alert({ tone = 'info', children }: { tone?: Tone; children: React.ReactNode }) {
  return <p role="status" className={`rounded-control border px-3 py-2 text-sm ${CLASS[tone]}`}>{children}</p>;
}
