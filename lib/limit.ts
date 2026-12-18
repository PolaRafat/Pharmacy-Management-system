import { query } from './db';

interface LockState {
  locked: boolean;
  retryMinutes?: number;
}

/** Failures are counted in the database, so a script hitting the API is limited too. */
export async function isLocked(
  kind: string,
  key: string,
  limit: number,
  minutes: number,
): Promise<LockState> {
  const rows = await query<{ n: number; first: Date | null }>(
    `select count(*)::int as n, min(created_at) as first
       from pharmacy.login_attempts
      where kind = $1 and key = $2 and created_at > now() - ($3 || ' minutes')::interval`,
    [kind, key, String(minutes)],
  );
  const row = rows[0];
  if (!row || row.n < limit) return { locked: false };
  const first = row.first ? new Date(row.first).getTime() : Date.now();
  const until = first + minutes * 60 * 1000;
  return { locked: true, retryMinutes: Math.max(1, Math.ceil((until - Date.now()) / 60000)) };
}

export async function noteFailure(kind: string, key: string): Promise<void> {
  await query('insert into pharmacy.login_attempts (kind, key) values ($1, $2)', [kind, key]);
}

export async function clearFailures(kind: string, key: string): Promise<void> {
  await query('delete from pharmacy.login_attempts where kind = $1 and key = $2', [kind, key]);
}
