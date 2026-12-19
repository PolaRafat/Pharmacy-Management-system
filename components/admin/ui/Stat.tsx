import type { ComponentType, SVGProps } from 'react';

type Tone = 'neutral' | 'brand' | 'warning' | 'danger' | 'info';

const TONE: Record<Tone, string> = {
  neutral: 'bg-black/[0.04] text-black/60',
  brand: 'bg-brand-50 text-brand-700',
  warning: 'bg-warning-50 text-warning-700',
  danger: 'bg-danger-50 text-danger-600',
  info: 'bg-info-50 text-info-700',
};

/** One number with its label. Tone marks a state, never decoration. */
export function Stat({ label, value, hint, tone = 'neutral', icon: Icon }: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
}) {
  return <div className="card p-3.5 sm:p-4">
    <div className="flex items-start justify-between gap-3">
      <p className="text-xs font-medium text-black/55">{label}</p>
      {Icon && <span className={`grid h-8 w-8 place-items-center rounded-control ${TONE[tone]}`}><Icon width={16} height={16} /></span>}
    </div>
    <p className="num mt-1.5 text-lg font-bold tracking-tight sm:mt-2 sm:text-xl">{value}</p>
    {hint && <p className="mt-1 text-xs text-black/45">{hint}</p>}
  </div>;
}
