import { sql } from '@vercel/postgres'

export { sql }

// Run fn(client) inside one transaction on a single pooled connection. client.query(text, params)
// works like pool.query. Use it when several statements must succeed or fail together
// (spending, rewards). Rolls back and rethrows on any error.
export async function withTx(fn) {
  const client = await sql.connect()
  try {
    await client.query('BEGIN')
    const out = await fn(client)
    await client.query('COMMIT')
    return out
  } catch (e) {
    try { await client.query('ROLLBACK') } catch {}
    throw e
  } finally {
    client.release()
  }
}

// The driver returns DATE columns as JS Dates (serialized as full ISO timestamps);
// the UI expects plain 'YYYY-MM-DD' strings.
const DATE_FIELDS = ['due', 'created_at', 'completed_at', 'date']

export function dateOnly(row) {
  if (!row) return row
  const out = { ...row }
  for (const k of DATE_FIELDS) {
    const v = out[k]
    if (v instanceof Date) {
      out[k] = `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`
    }
  }
  return out
}
