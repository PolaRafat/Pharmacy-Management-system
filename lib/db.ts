import { Pool } from 'pg';

declare global {
  // eslint-disable-next-line no-var
  var __pharmacyPool: Pool | undefined;
}

export function pool(): Pool {
  if (!global.__pharmacyPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set');
    global.__pharmacyPool = new Pool({
      connectionString,
      max: 4,
    });
    global.__pharmacyPool.on('error', () => console.error('An idle database connection closed.'));
  }
  return global.__pharmacyPool;
}

export async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await pool().query(sql, params);
  return result.rows as T[];
}

export async function one<T>(sql: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}
