import { Pool } from 'pg';
import { readFileSync } from 'node:fs';
const url = readFileSync('.env.local','utf8').trim().replace(/^DATABASE_URL=/,'');
const pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false } });
const { rows } = await pool.query("select id,name_ar,brand,size,form,cat,price,compare_at_price,tags from pharmacy.store_products order by id");
for (const r of rows) console.log([r.id,r.name_ar,r.brand,r.size,r.form,r.price,r.compare_at_price,(r.tags||'').slice(0,40)].join(' | '));
await pool.end();
