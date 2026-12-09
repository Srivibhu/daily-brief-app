import { withAuth } from '../../../lib/auth'
import { sql, dateOnly } from '../../../lib/db'
import { calFetch, normalizeEvent, isConnected, CalendarAuthError } from '../../../lib/googlecal'

export default withAuth(async function handler(req, res) {
  const userId = req.userId

  if (req.method === 'GET') {
    if (!(await isConnected(userId))) return res.status(200).json({ connected: false, events: [] })
    const { start, end } = req.query
    // Default to a wide window if not given (±45 days around today)
    const timeMin = (start ? new Date(start + 'T00:00:00') : new Date(Date.now() - 45 * 864e5)).toISOString()
    const timeMax = (end ? new Date(end + 'T23:59:59') : new Date(Date.now() + 45 * 864e5)).toISOString()
    try {
      const q = new URLSearchParams({ timeMin, timeMax, singleEvents: 'true', orderBy: 'startTime', maxResults: '2500' })
      const data = await calFetch(userId, 'GET', `/calendars/primary/events?${q}`)
      const events = (data.items || [])
        .filter(ev => ev.status !== 'cancelled' && ev.eventType !== 'workingLocation')
        .map(normalizeEvent)
      // Mark which events are linked to a task in this app
      const { rows } = await sql`SELECT id, google_event_id FROM tasks WHERE user_id = ${userId} AND google_event_id IS NOT NULL`
      const linked = new Map(rows.map(r => [r.google_event_id, r.id]))
      for (const e of events) e.taskId = linked.get(e.id) || null
      return res.status(200).json({ connected: true, events })
    } catch (e) {
      if (e instanceof CalendarAuthError) return res.status(200).json({ connected: false, needsReconnect: true, events: [] })
      console.error(e)
      return res.status(502).json({ error: 'Could not load calendar' })
    }
  }

  if (req.method === 'POST') {
    // Create a standalone Google event (managed in-app, not tied to a task)
    const { title, date, time, durationMin, tz } = req.body || {}
    if (!title || !date) return res.status(400).json({ error: 'Title and date are required' })
    let body
    if (time) {
      const start = `${date}T${time.length === 5 ? time + ':00' : time}`
      const endD = new Date(start); endD.setMinutes(endD.getMinutes() + (durationMin || 60))
      const pad = n => String(n).padStart(2, '0')
      const end = `${endD.getFullYear()}-${pad(endD.getMonth() + 1)}-${pad(endD.getDate())}T${pad(endD.getHours())}:${pad(endD.getMinutes())}:00`
      body = { summary: title, start: { dateTime: start, timeZone: tz || 'America/New_York' }, end: { dateTime: end, timeZone: tz || 'America/New_York' } }
    } else {
      const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)
      body = { summary: title, start: { date }, end: { date: d.toISOString().slice(0, 10) } }
    }
    try {
      const ev = await calFetch(userId, 'POST', '/calendars/primary/events', body)
      return res.status(201).json({ event: normalizeEvent(ev) })
    } catch (e) {
      if (e instanceof CalendarAuthError) return res.status(409).json({ error: 'reconnect', needsReconnect: true })
      console.error(e)
      return res.status(502).json({ error: 'Could not create event' })
    }
  }

  return res.status(405).end()
})
