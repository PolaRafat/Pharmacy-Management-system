import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const c = await pool.query("select coalesce(cat,'(none)') as cat, count(*)::int n from pharmacy.store_products where active group by 1 order by 2 desc");
console.log('cats', JSON.stringify(c.rows));
const s = await pool.query(`select p.id, p.name_ar, p.price::float price, p.cat, m.qty::int qty from pharmacy.store_products p left join pharmacy.medicines m on m.id=p.medicine_id and m.active where p.active order by p.id`);
console.log('rows', JSON.stringify(s.rows));
await pool.end();
