import { withAuth } from '../../../lib/auth'
import { cleanLink } from '../../../lib/security'
import { sql, dateOnly } from '../../../lib/db'

export default withAuth(async function handler(req, res) {
  const userId = req.userId

  if (req.method === 'GET') {
    try {
      // Only the columns the app uses (no user id, Google etags or sync hashes), and the per-day progress
      // history is dropped for tasks finished over two months ago. The board loads this on every visit
      // and after every calendar sync, so it stays small as the list grows.
      const { rows } = await sql`
        SELECT id, name, notes, progress, tags, priority, link, due, due_time,
               CASE WHEN progress = 100 AND completed_at < CURRENT_DATE - 60 THEN '[]'::jsonb ELSE history END AS history,
               created_at, completed_at, repeat_type, repeat_interval, google_event_id, from_google
        FROM tasks WHERE user_id = ${userId}
        ORDER BY created_at DESC LIMIT 5000`
      return res.status(200).json(rows.map(dateOnly))
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'Something went wrong' })
    }
  }

  if (req.method === 'POST') {
    const { name, notes, progress, tags, priority, link, due, due_time, history,
            repeat_type, repeat_interval } = req.body
    if (!name || typeof name !== 'string' || name.length > 500) return res.status(400).json({ error: 'Name must be 1 to 500 characters' })
    const rtype    = ['daily','weekly'].includes(repeat_type) ? repeat_type : 'none'
    const rinterval = (Number.isInteger(repeat_interval) && repeat_interval >= 1 && repeat_interval <= 365) ? repeat_interval : 1
    try {
      const { rows } = await sql`
        INSERT INTO tasks (user_id, name, notes, progress, tags, priority, link, due, due_time, history,
                           repeat_type, repeat_interval)
        VALUES (${userId}, ${name}, ${notes || ''}, ${progress || 0},
                ${tags || []}::text[], ${priority || null}, ${cleanLink(link)},
                ${due || null}, ${due_time || null}, ${JSON.stringify(history || [])}::jsonb,
                ${rtype}, ${rinterval})
        RETURNING *`
      return res.status(201).json(dateOnly(rows[0]))
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'Something went wrong' })
    }
  }

  return res.status(405).end()
})
