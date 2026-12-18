import { randomBytes, scryptSync } from 'node:crypto';
import { Client } from 'pg';

const { DATABASE_URL, DEMO_STAFF_PASSWORD } = process.env;
if (!DATABASE_URL || !DEMO_STAFF_PASSWORD || DEMO_STAFF_PASSWORD.length < 8) {
  throw new Error('Provide DATABASE_URL and a local DEMO_STAFF_PASSWORD of at least eight characters.');
}
const url = new URL(DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
  throw new Error('This seed helper only supports a local PostgreSQL server.');
}
const client = new Client({ connectionString: DATABASE_URL });
const salt = randomBytes(16).toString('hex');
const encoded = `scrypt$${salt}$${scryptSync(DEMO_STAFF_PASSWORD, salt, 64).toString('hex')}`;
await client.connect();
try {
  await client.query(`insert into pharmacy.users (name,name_ar,email,role,password_hash)
    values ('Local Demo Owner','مدير تجريبي','local-demo@example.test','Owner',$1)
    on conflict (email) do nothing`, [encoded]);
  console.log('Local staff login: local-demo@example.test');
} finally { await client.end(); }
