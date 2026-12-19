/** Money and numbers as the admin shows them: Latin digits, Egyptian pounds. */
export function money(amount: number): string {
  return `${amount.toLocaleString('en-EG', { maximumFractionDigits: 2 })} ج.م`;
}

export function num(value: number): string {
  return value.toLocaleString('en-EG');
}

export function date(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : '—';
}

export function dateTime(value: string | null | undefined): string {
  return value ? value.slice(0, 16).replace('T', ' ') : '—';
}
