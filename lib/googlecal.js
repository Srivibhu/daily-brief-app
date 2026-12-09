import crypto from 'crypto'
import { OAuth2Client } from 'google-auth-library'
import { sql } from './db'

// Scopes for two-way calendar sync (read/write events on the user's calendars).
export const CAL_SCOPES = [
  'openid', 'email', 'profile',
  'https://www.googleapis.com/auth/calendar.events',
]

const CAL_BASE = 'https://www.googleapis.com/calendar/v3'

// Lazy schema migration (same pattern as the google_id login migration), so the
// feature works whatever order the deploy and the manual SQL run happen in.
let _schemaReady = null
export function ensureSchema() {
  if (!_schemaReady) {
    _schemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS google_tokens (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        refresh_token TEXT NOT NULL, access_token TEXT, expiry TIMESTAMPTZ,
        scope TEXT, sync_token TEXT, connected_at TIMESTAMPTZ DEFAULT NOW())`
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_event_id TEXT`
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_etag TEXT`
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS from_google BOOLEAN DEFAULT FALSE`
      await sql`ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_synced_hash TEXT`
    })().catch(e => { _schemaReady = null; throw e })
  }
  return _schemaReady
}

// ── Encryption at rest (AES-256-GCM) ─────────────────────────────────────────
// Key comes from GOOGLE_TOKEN_ENC_KEY: 32 bytes as base64 or hex. Refresh tokens
// are long-lived credentials, so they are never stored in plaintext.
function encKey() {
  const raw = process.env.GOOGLE_TOKEN_ENC_KEY
  if (!raw) throw new Error('GOOGLE_TOKEN_ENC_KEY is not set')
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
  if (buf.length !== 32) throw new Error('GOOGLE_TOKEN_ENC_KEY must decode to 32 bytes')
  return buf
}

export function encrypt(plain) {
  if (plain == null) return null
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv)
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  // iv.tag.ciphertext, all base64
  return `${iv.toString('base64')}.${tag.toString('base64')}.${ct.toString('base64')}`
}

export function decrypt(blob) {
  if (!blob) return null
  const [ivB, tagB, ctB] = String(blob).split('.')
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(ivB, 'base64'))
  decipher.setAuthTag(Buffer.from(tagB, 'base64'))
  return Buffer.concat([decipher.update(Buffer.from(ctB, 'base64')), decipher.final()]).toString('utf8')
}

// ── OAuth client ─────────────────────────────────────────────────────────────
export function oauthClient(redirectUri) {
  return new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, redirectUri)
}

export function calRedirectUri(req) {
  const origin = process.env.NEXT_PUBLIC_APP_URL || `https://${req.headers.host}`
  return `${origin}/api/calendar/callback`
}

// ── Token storage ────────────────────────────────────────────────────────────
export async function saveTokens(userId, { refresh_token, access_token, expiry_date, scope }) {
  await ensureSchema()
  const encRefresh = refresh_token ? encrypt(refresh_token) : null
  const encAccess = access_token ? encrypt(access_token) : null
  const expiry = expiry_date ? new Date(expiry_date).toISOString() : null
  if (encRefresh) {
    // First connect (or re-consent): upsert everything.
    await sql`
      INSERT INTO google_tokens (user_id, refresh_token, access_token, expiry, scope)
      VALUES (${userId}, ${encRefresh}, ${encAccess}, ${expiry}, ${scope || null})
      ON CONFLICT (user_id) DO UPDATE SET
        refresh_token = EXCLUDED.refresh_token,
        access_token = EXCLUDED.access_token,
        expiry = EXCLUDED.expiry,
        scope = EXCLUDED.scope,
        connected_at = NOW()`
  } else {
    // Token refresh: keep the existing refresh_token, just update the access token.
    await sql`
      UPDATE google_tokens SET access_token = ${encAccess}, expiry = ${expiry}
      WHERE user_id = ${userId}`
  }
}

export async function isConnected(userId) {
  await ensureSchema()
  const { rows } = await sql`SELECT 1 FROM google_tokens WHERE user_id = ${userId} LIMIT 1`
  return rows.length > 0
}

export async function disconnect(userId) {
  // Best-effort revoke at Google, then drop the row and unlink tasks.
  try {
    const { rows } = await sql`SELECT refresh_token FROM google_tokens WHERE user_id = ${userId} LIMIT 1`
    if (rows[0]) {
      const rt = decrypt(rows[0].refresh_token)
      await fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(rt), { method: 'POST' }).catch(() => {})
    }
  } catch {}
  await sql`DELETE FROM google_tokens WHERE user_id = ${userId}`
  await sql`UPDATE tasks SET google_event_id = NULL, google_etag = NULL WHERE user_id = ${userId}`
}

// Thrown when the stored grant is no longer valid (user revoked access etc.).
export class CalendarAuthError extends Error {}

// Return a valid access token, refreshing via the stored refresh token if needed.
export async function getAccessToken(userId) {
  await ensureSchema()
  const { rows } = await sql`
    SELECT refresh_token, access_token, expiry FROM google_tokens WHERE user_id = ${userId} LIMIT 1`
  if (!rows[0]) throw new CalendarAuthError('not_connected')

  const now = Date.now()
  const exp = rows[0].expiry ? new Date(rows[0].expiry).getTime() : 0
  // Reuse the cached access token if it has >60s left.
  if (rows[0].access_token && exp - now > 60_000) {
    try { return decrypt(rows[0].access_token) } catch {}
  }

  const refreshToken = decrypt(rows[0].refresh_token)
  const client = oauthClient()
  client.setCredentials({ refresh_token: refreshToken })
  let tokenResponse
  try {
    tokenResponse = await client.getAccessToken() // refreshes if needed
  } catch (e) {
    throw new CalendarAuthError('invalid_grant')
  }
  const creds = client.credentials
  const access = tokenResponse?.token || creds.access_token
  if (!access) throw new CalendarAuthError('no_access_token')
  await saveTokens(userId, { access_token: access, expiry_date: creds.expiry_date })
  return access
}

// ── Calendar REST helper ─────────────────────────────────────────────────────
// calFetch(userId, 'GET', '/calendars/primary/events?...') → parsed JSON.
export async function calFetch(userId, method, path, body) {
  const token = await getAccessToken(userId)
  const res = await fetch(CAL_BASE + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401) throw new CalendarAuthError('unauthorized')
  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Calendar API ${res.status}`)
    err.status = res.status
    err.googleError = data?.error
    throw err
  }
  return data
}

// ── Normalisation helpers ────────────────────────────────────────────────────
// Turn a Google event into the shape the app's calendar renders.
export function normalizeEvent(ev) {
  const allDay = !!ev.start?.date
  const startRaw = ev.start?.dateTime || ev.start?.date || null
  const endRaw = ev.end?.dateTime || ev.end?.date || null
  // Local date for month-grid bucketing (first 10 chars of the ISO / all-day date)
  const date = (ev.start?.date || (ev.start?.dateTime || '').slice(0, 10)) || null
  const time = allDay ? null : (ev.start?.dateTime || '').slice(11, 16) || null
  return {
    id: ev.id,
    title: ev.summary || '(no title)',
    date, time, allDay,
    start: startRaw, end: endRaw,
    etag: ev.etag,
    htmlLink: ev.htmlLink,
    status: ev.status, // 'confirmed' | 'cancelled' | ...
  }
}

// Build a Google event body from a task. All-day when the task has no time,
// otherwise a timed event in the caller-provided timezone.
export function eventBodyFromTask(task, tz) {
  const body = {
    summary: task.name,
    description: `From Daily Brief${task.notes ? '\n\n' + String(task.notes).replace(/<[^>]+>/g, ' ').trim().slice(0, 500) : ''}`,
  }
  if (task.due_time) {
    const start = `${task.due}T${task.due_time.length === 5 ? task.due_time + ':00' : task.due_time}`
    const endD = new Date(`${start}`)
    endD.setHours(endD.getHours() + 1)
    const pad = n => String(n).padStart(2, '0')
    const end = `${endD.getFullYear()}-${pad(endD.getMonth() + 1)}-${pad(endD.getDate())}T${pad(endD.getHours())}:${pad(endD.getMinutes())}:00`
    body.start = { dateTime: start, timeZone: tz || 'America/New_York' }
    body.end = { dateTime: end, timeZone: tz || 'America/New_York' }
  } else {
    body.start = { date: task.due }
    // all-day end is exclusive → next day
    const d = new Date(task.due + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)
    body.end = { date: d.toISOString().slice(0, 10) }
  }
  return body
}
