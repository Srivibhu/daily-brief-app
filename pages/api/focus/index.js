import { withAuth } from '../../../lib/auth'
import { sql, withTx, dateOnly } from '../../../lib/db'
import { rewardFocus, clientDay } from '../../../lib/ledger'

export default withAuth(async function handler(req, res) {
  const userId = req.userId

  if (req.method === 'GET') {
    // Return last 90 days of focus sessions grouped by date
    const since = new Date()
    since.setDate(since.getDate() - 90)
    const { rows } = await sql`
      SELECT * FROM focus_sessions
      WHERE user_id = ${userId} AND date >= ${since.toISOString().slice(0, 10)}
      ORDER BY date DESC`
    return res.status(200).json(rows.map(dateOnly))
  }

  if (req.method === 'POST') {
    const { date, minutes, completed, task_name, time_of_day, manual } = req.body || {}
    // the stats keep whatever was logged, but only sane values: a whole number of minutes, a real recent date
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 720) return res.status(400).json({ error: 'minutes must be a whole number from 1 to 720' })
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return res.status(400).json({ error: 'date must be YYYY-MM-DD' })
    const ageDays = (Date.parse(clientDay(req) + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 864e5
    if (ageDays > 400 || ageDays < -1) return res.status(400).json({ error: 'date is out of range' })
    try {
      const day = clientDay(req)
      const out = await withTx(async c => {
        const { rows: [row] } = await c.query(
          `INSERT INTO focus_sessions (user_id, date, minutes, completed, task_name, time_of_day, manual)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
          [userId, date, minutes, !!completed, task_name ? String(task_name).slice(0, 500) : null,
           time_of_day ? String(time_of_day).slice(0, 20) : null, !!manual])
        // lilies are only paid for a finished timer block logged for today; the server decides, not the client
        const reward = date === day ? await rewardFocus(c, userId, row, day) : { lilies: 0, why: 'olddate' }
        return { row, reward }
      })
      return res.status(201).json({ ...dateOnly(out.row), _reward: out.reward })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ error: 'Something went wrong' })
    }
  }

  if (req.method === 'DELETE') {
    // Delete a specific session by id
    const { id } = req.body || {}
    if (!id) return res.status(400).json({ error: 'id required' })
    const { rowCount } = await sql`
      DELETE FROM focus_sessions WHERE id = ${id} AND user_id = ${userId}`
    if (!rowCount) return res.status(404).json({ error: 'Session not found' })
    return res.status(204).end()
  }

  return res.status(405).end()
})
