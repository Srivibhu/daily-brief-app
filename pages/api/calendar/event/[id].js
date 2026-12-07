import { withAuth } from '../../../../lib/auth'
import { sql } from '../../../../lib/db'
import { calFetch, normalizeEvent, CalendarAuthError } from '../../../../lib/googlecal'

export default withAuth(async function handler(req, res) {
  const userId = req.userId
  const { id } = req.query

  if (req.method === 'PATCH' || req.method === 'PUT') {
    const { title, date, time, durationMin, tz } = req.body || {}
    const body = {}
    if (title !== undefined) body.summary = title
    if (date !== undefined) {
      if (time) {
        const start = `${date}T${time.length === 5 ? time + ':00' : time}`
        const endD = new Date(start); endD.setMinutes(endD.getMinutes() + (durationMin || 60))
        const pad = n => String(n).padStart(2, '0')
        const end = `${endD.getFullYear()}-${pad(endD.getMonth() + 1)}-${pad(endD.getDate())}T${pad(endD.getHours())}:${pad(endD.getMinutes())}:00`
        body.start = { dateTime: start, timeZone: tz || 'America/New_York' }
        body.end = { dateTime: end, timeZone: tz || 'America/New_York' }
      } else {
        const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)
        body.start = { date }; body.end = { date: d.toISOString().slice(0, 10) }
      }
    }
    try {
      const ev = await calFetch(userId, 'PATCH', `/calendars/primary/events/${encodeURIComponent(id)}`, body)
      return res.status(200).json({ event: normalizeEvent(ev) })
    } catch (e) {
      if (e instanceof CalendarAuthError) return res.status(409).json({ error: 'reconnect', needsReconnect: true })
      console.error(e)
      return res.status(502).json({ error: 'Could not update event' })
    }
  }

  if (req.method === 'DELETE') {
    try {
      await calFetch(userId, 'DELETE', `/calendars/primary/events/${encodeURIComponent(id)}`)
      // If a task was linked to this event, unlink it
      await sql`UPDATE tasks SET google_event_id = NULL, google_etag = NULL WHERE user_id = ${userId} AND google_event_id = ${id}`
      return res.status(204).end()
    } catch (e) {
      if (e instanceof CalendarAuthError) return res.status(409).json({ error: 'reconnect', needsReconnect: true })
      console.error(e)
      return res.status(502).json({ error: 'Could not delete event' })
    }
  }

  return res.status(405).end()
})
