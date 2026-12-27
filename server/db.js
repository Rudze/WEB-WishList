// db.js : connexion PostgreSQL (pool) + création des tables au démarrage
import { readFile } from 'node:fs/promises'
import pg from 'pg'

export const pool = new pg.Pool({
  host: process.env.PGHOST || 'postgres',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'wishlist',
  user: process.env.PGUSER || 'wishlist',
  password: process.env.PGPASSWORD,
  // PGSSL=true : pg_hba.conf du HomeLab refuse toute connexion réseau sans TLS (certificat auto-signé)
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : false,
  max: 10,
})

export const query = (text, params) => pool.query(text, params)

export async function migrate() {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  await pool.query(sql)
  await pool.query('DELETE FROM sessions WHERE expires_at < now()')
}
