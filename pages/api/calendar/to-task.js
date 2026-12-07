import { withAuth } from '../../../lib/auth'
import { sql, dateOnly } from '../../../lib/db'
import { calFetch, normalizeEvent, CalendarAuthError } from '../../../lib/googlecal'

// POST { eventId } — create a task mirroring a Google event (idempotent).
export default withAuth(async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  const userId = req.userId
  const { eventId } = req.body || {}
  if (!eventId) return res.status(400).json({ error: 'eventId is required' })

  // Already linked? return the existing task.
  const { rows: existing } = await sql`
    SELECT * FROM tasks WHERE user_id = ${userId} AND google_event_id = ${eventId} LIMIT 1`
  if (existing[0]) return res.status(200).json({ task: dateOnly(existing[0]), existed: true })

  try {
    const ev = await calFetch(userId, 'GET', `/calendars/primary/events/${encodeURIComponent(eventId)}`)
    const n = normalizeEvent(ev)
    const { rows } = await sql`
      INSERT INTO tasks (user_id, name, due, due_time, google_event_id, google_etag, from_google)
      VALUES (${userId}, ${n.title}, ${n.date}, ${n.time || null}, ${n.id}, ${n.etag}, TRUE)
      RETURNING *`
    return res.status(201).json({ task: dateOnly(rows[0]) })
  } catch (e) {
    if (e instanceof CalendarAuthError) return res.status(409).json({ error: 'reconnect', needsReconnect: true })
    console.error(e)
    return res.status(502).json({ error: 'Could not convert event' })
  }
})
