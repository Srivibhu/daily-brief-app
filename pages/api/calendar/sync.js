import crypto from 'crypto'
import { withAuth } from '../../../lib/auth'
import { sql, dateOnly } from '../../../lib/db'
import { calFetch, eventBodyFromTask, isConnected, CalendarAuthError } from '../../../lib/googlecal'

// A short fingerprint of the fields that define a task's calendar event. Stored
// on the task after each successful push, so a later sync can skip tasks that
// haven't changed instead of re-sending every one.
function fingerprint(t) {
  const notes = String(t.notes || '').replace(/<[^>]+>/g, ' ').trim().slice(0, 500)
  return crypto.createHash('sha1')
    .update(`${t.name}|${t.due}|${t.due_time || ''}|${notes}`)
    .digest('hex')
}

// POST { tz, start?, end? } — push tasks with a due date to Google Calendar.
// Incremental: only new tasks are created and only changed tasks are updated;
// unchanged tasks are skipped. App is source of truth.
export default withAuth(async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  const userId = req.userId
  if (!(await isConnected(userId))) return res.status(200).json({ connected: false })

  const { tz, start, end } = req.body || {}
  const lo = start || new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)
  const hi = end || new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10)

  const result = { created: 0, updated: 0, skipped: 0, deleted: 0, errors: 0 }
  try {
    const { rows: due } = await sql`
      SELECT * FROM tasks
      WHERE user_id = ${userId} AND due IS NOT NULL AND due >= ${lo} AND due <= ${hi}
      ORDER BY due LIMIT 200`

    for (const t of due.map(dateOnly)) {
      const fp = fingerprint(t)
      // Unchanged and already on the calendar → skip (no API call).
      if (t.google_event_id && t.google_synced_hash === fp) { result.skipped++; continue }

      const body = eventBodyFromTask(t, tz)
      try {
        if (t.google_event_id) {
          try {
            const ev = await calFetch(userId, 'PATCH', `/calendars/primary/events/${encodeURIComponent(t.google_event_id)}`, body)
            await sql`UPDATE tasks SET google_etag = ${ev.etag}, google_synced_hash = ${fp} WHERE id = ${t.id}`
            result.updated++
          } catch (err) {
            if (err.status === 404 || err.status === 410) {
              const ev = await calFetch(userId, 'POST', '/calendars/primary/events', body)
              await sql`UPDATE tasks SET google_event_id = ${ev.id}, google_etag = ${ev.etag}, google_synced_hash = ${fp} WHERE id = ${t.id}`
              result.created++
            } else throw err
          }
        } else {
          const ev = await calFetch(userId, 'POST', '/calendars/primary/events', body)
          await sql`UPDATE tasks SET google_event_id = ${ev.id}, google_etag = ${ev.etag}, google_synced_hash = ${fp} WHERE id = ${t.id}`
          result.created++
        }
      } catch (err) {
        if (err instanceof CalendarAuthError) return res.status(409).json({ error: 'reconnect', needsReconnect: true })
        console.error('sync task', t.id, err.message)
        result.errors++
      }
    }

    // Tasks whose due date was cleared but still linked → delete the event
    const { rows: orphans } = await sql`
      SELECT id, google_event_id FROM tasks
      WHERE user_id = ${userId} AND due IS NULL AND google_event_id IS NOT NULL LIMIT 200`
    for (const t of orphans) {
      try {
        await calFetch(userId, 'DELETE', `/calendars/primary/events/${encodeURIComponent(t.google_event_id)}`)
      } catch (err) { if (!(err.status === 404 || err.status === 410)) result.errors++ }
      await sql`UPDATE tasks SET google_event_id = NULL, google_etag = NULL, google_synced_hash = NULL WHERE id = ${t.id}`
      result.deleted++
    }

    return res.status(200).json({ connected: true, ...result })
  } catch (e) {
    if (e instanceof CalendarAuthError) return res.status(409).json({ error: 'reconnect', needsReconnect: true })
    console.error(e)
    return res.status(502).json({ error: 'Sync failed' })
  }
})
