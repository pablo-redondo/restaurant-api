import { readdirSync, readFileSync } from 'fs'
import path from 'path'
import type { Pool } from 'pg'
import pool from './pool.js'

// Desde src/db con tsx y desde dist/db ya compilado: los .sql solo están en src.
const CARPETA = path.join(__dirname, '..', '..', 'src', 'db', 'migrations')

/** Aplica las migraciones pendientes, por orden y cada una en su transacción. Devuelve las aplicadas. */
export async function migrar(db: Pool): Promise<string[]> {
  const aplicadas: string[] = []
  const client = await db.connect()

  try {
    // Dos despliegues a la vez se esperan en vez de pisarse.
    await client.query("SELECT pg_advisory_lock(hashtext('restaurant-api:migrations'))")
    await client.query('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT NOW())')
    const { rows } = await client.query('SELECT name FROM migrations')
    const hechas = new Set(rows.map((r) => r.name))

    for (const archivo of readdirSync(CARPETA).filter((f) => f.endsWith('.sql')).sort()) {
      if (hechas.has(archivo)) continue
      try {
        await client.query('BEGIN')
        await client.query(readFileSync(path.join(CARPETA, archivo), 'utf8'))
        await client.query('INSERT INTO migrations (name) VALUES ($1)', [archivo])
        await client.query('COMMIT')
      } catch (err) {
        await client.query('ROLLBACK')
        throw err
      }
      aplicadas.push(archivo)
    }
    return aplicadas
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('restaurant-api:migrations'))").catch(() => {})
    client.release()
  }
}

if (require.main === module) {
  migrar(pool)
    .then((aplicadas) => console.log(aplicadas.length ? `Migraciones aplicadas: ${aplicadas.join(', ')}` : 'No hay migraciones pendientes'))
    .catch((err) => {
      console.error(err)
      process.exitCode = 1
    })
    .finally(() => pool.end())
}
