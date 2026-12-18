import { EARN, itemById, isSkin } from './shop'

// The economy, server side. Balances are never stored as a number: every lily, pearl and task credit
// is a row in `ledger`, and a balance is a SUM. Rewards insert with ON CONFLICT DO NOTHING on
// (user, reason, ref, currency), so the same focus session or task can never pay twice, and each
// user's writes take one advisory lock so caps and purchases can't be raced from two tabs.
//
// Every function takes `q`, anything with .query(text, params): a pooled client from withTx() in the
// API, or an in-memory database in the tests.

export class ShopError extends Error {
  constructor(message, status = 400) { super(message); this.status = status }
}

const lock = (q, userId) => q.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['ledger:' + userId])
const utcDay = (d = new Date()) => d.toISOString().slice(0, 10)

// The user's calendar day for caps. The browser sends its local date (x-client-date); we only trust it
// within a day of the server's, so nobody can shift the cap window by more than the timezone allows.
export function clientDay(req, now = new Date()) {
  const raw = String(req?.headers?.['x-client-date'] || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return utcDay(now)
  const diff = Math.abs(Date.parse(raw + 'T00:00:00Z') - Date.parse(utcDay(now) + 'T00:00:00Z')) / 864e5
  return diff <= 1 ? raw : utcDay(now)
}

// Balances and today's progress, plus the pet row and all-time totals, in one round trip
export async function snapshot(q, userId, day) {
  const { rows: [r] } = await q.query(`
    SELECT p.name, p.skin, p.owned, p.decor, f.minutes, t.done, l.*
    FROM (SELECT $1::uuid AS id) u
    LEFT JOIN pets p ON p.user_id = u.id
    CROSS JOIN (SELECT COALESCE(SUM(minutes), 0)::int AS minutes FROM focus_sessions WHERE user_id = $1::uuid) f
    CROSS JOIN (SELECT COUNT(*)::int AS done FROM tasks WHERE user_id = $1::uuid AND progress = 100) t
    CROSS JOIN (
      SELECT COALESCE(SUM(amount) FILTER (WHERE currency = 'lilies'), 0)::int AS lilies,
             COALESCE(SUM(amount) FILTER (WHERE currency = 'pearls'), 0)::int AS pearls,
             COALESCE(SUM(amount) FILTER (WHERE currency = 'credit'), 0)::int AS credits,
             COALESCE(SUM(amount) FILTER (WHERE reason = 'focus' AND day = $2::date), 0)::int AS lilies_today,
             COALESCE(SUM(amount) FILTER (WHERE reason = 'taskbatch' AND day = $2::date), 0)::int AS pearls_today
      FROM ledger WHERE user_id = $1::uuid) l`, [userId, day])
  return {
    name: r.name || '', skin: r.skin || 'bluebird', owned: r.owned || ['bluebird'], decor: r.decor || [],
    totalMinutes: r.minutes, tasksDone: r.done,
    lilies: Math.max(0, r.lilies), pearls: Math.max(0, r.pearls),
    taskCredits: r.credits, pearlProgress: r.credits % EARN.tasksPerPearl,
    liliesToday: r.lilies_today, liliesCap: EARN.liliesPerDay,
    pearlsToday: r.pearls_today, pearlsCap: EARN.pearlsPerDay,
  }
}

// ── Focus: one lily per finished timer block ─────────────────────────────────
// Call inside withTx, after inserting the session row. Returns { lilies, why? }.
export async function rewardFocus(q, userId, session, day) {
  const { id, minutes, completed, manual, created_at } = session
  if (manual) return { lilies: 0, why: 'manual' }
  if (!completed) return { lilies: 0, why: 'unfinished' }
  if (!(minutes >= EARN.focusMinMinutes)) return { lilies: 0, why: 'short' }
  await lock(q, userId)

  // a timer can't finish blocks faster than they take: this one must land well after the previous one
  const { rows: [prev] } = await q.query(
    `SELECT EXTRACT(EPOCH FROM ($3::timestamptz - created_at)) / 60 AS gap
     FROM focus_sessions
     WHERE user_id = $1 AND id <> $2 AND completed AND NOT manual AND created_at <= $3::timestamptz
     ORDER BY created_at DESC LIMIT 1`, [userId, id, created_at])
  if (prev && Number(prev.gap) < minutes * 0.7) return { lilies: 0, why: 'fast' }

  const { rows: [t] } = await q.query(
    `SELECT COALESCE(SUM(amount), 0)::int AS n FROM ledger
     WHERE user_id = $1 AND reason = 'focus' AND day = $2::date`, [userId, day])
  if (t.n + EARN.liliesPerBlock > EARN.liliesPerDay) return { lilies: 0, why: 'cap' }

  const { rowCount } = await q.query(
    `INSERT INTO ledger (user_id, currency, amount, reason, ref, day)
     VALUES ($1, 'lilies', $2, 'focus', $3, $4::date) ON CONFLICT DO NOTHING`,
    [userId, EARN.liliesPerBlock, String(id), day])
  return rowCount ? { lilies: EARN.liliesPerBlock } : { lilies: 0, why: 'again' }
}

// ── Tasks: every fifth finished task is a bag of pearls ──────────────────────
// Call inside withTx when a task goes from unfinished to finished. `task` is the saved row.
// Each finished task earns one credit (once, ever); five credits make a pearl, up to a daily cap.
// A pearl held back by the cap is paid on the next finished task, not lost.
export async function rewardTask(q, userId, task, day, now = Date.now()) {
  if (task.progress !== 100) return { credit: false, why: 'unfinished' }
  const born = task.created_ts ? new Date(task.created_ts).getTime() : 0
  if (now - born < EARN.taskMinAgeMin * 60e3) return { credit: false, why: 'new' }
  await lock(q, userId)

  const { rowCount } = await q.query(
    `INSERT INTO ledger (user_id, currency, amount, reason, ref, day)
     VALUES ($1, 'credit', 1, 'task', $2, $3::date) ON CONFLICT DO NOTHING`, [userId, String(task.id), day])
  if (!rowCount) return { credit: false, why: 'again' }

  const { rows: [s] } = await q.query(
    `SELECT COALESCE(SUM(amount) FILTER (WHERE currency = 'credit'), 0)::int AS credits,
            COUNT(*) FILTER (WHERE reason = 'taskbatch')::int AS batches,
            COALESCE(SUM(amount) FILTER (WHERE reason = 'taskbatch' AND day = $2::date), 0)::int AS today
     FROM ledger WHERE user_id = $1`, [userId, day])
  const want = Math.floor(s.credits / EARN.tasksPerPearl)
  let paid = 0
  while (s.batches + paid < want && s.today + paid < EARN.pearlsPerDay) {
    paid++
    await q.query(
      `INSERT INTO ledger (user_id, currency, amount, reason, ref, day)
       VALUES ($1, 'pearls', 1, 'taskbatch', $2, $3::date) ON CONFLICT DO NOTHING`, [userId, 'b' + (s.batches + paid), day])
  }
  return { credit: true, pearls: paid, progress: s.credits % EARN.tasksPerPearl, capped: s.batches + paid < want }
}

// ── Spending ─────────────────────────────────────────────────────────────────
// Call inside withTx. Buys a bird colour or a piece of the scene; throws ShopError if it can't.
export async function purchase(q, userId, itemId, day) {
  const item = itemById(itemId)
  if (!item) throw new ShopError('Unknown item')
  await lock(q, userId)
  await q.query('INSERT INTO pets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId])
  const { rows: [pet] } = await q.query('SELECT owned, decor FROM pets WHERE user_id = $1', [userId])
  const skin = isSkin(itemId)
  if ((skin ? pet.owned : pet.decor).includes(itemId)) throw new ShopError('Already yours')

  const { lilies, pearls } = item.price
  const { rows: [b] } = await q.query(
    `SELECT COALESCE(SUM(amount) FILTER (WHERE currency = 'lilies'), 0)::int AS lilies,
            COALESCE(SUM(amount) FILTER (WHERE currency = 'pearls'), 0)::int AS pearls
     FROM ledger WHERE user_id = $1`, [userId])
  if (b.lilies < lilies || b.pearls < pearls) throw new ShopError('Not enough lilies or pearls yet')

  for (const [cur, n] of [['lilies', lilies], ['pearls', pearls]]) {
    if (n > 0) await q.query(
      `INSERT INTO ledger (user_id, currency, amount, reason, ref, day) VALUES ($1, $2, $3, 'spend', $4, $5::date)`,
      [userId, cur, -n, itemId, day])
  }
  if (skin) await q.query('UPDATE pets SET owned = array_append(owned, $2), skin = $2 WHERE user_id = $1', [userId, itemId])
  else await q.query('UPDATE pets SET decor = array_append(decor, $2) WHERE user_id = $1', [userId, itemId])
  return item
}
