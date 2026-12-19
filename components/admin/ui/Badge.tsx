type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const CLASS: Record<Tone, string> = {
  neutral: 'badge-neutral', success: 'badge-success', warning: 'badge-warning',
  danger: 'badge-danger', info: 'badge-info',
};

/** A status pill. The label carries the meaning; colour only reinforces it. */
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={CLASS[tone]}>{children}</span>;
}
