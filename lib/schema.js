import { sql } from './db'

// The one place the database schema is defined and upgraded.
//
// Every API request used to run ALTER TABLE ... IF NOT EXISTS (each takes a table lock even when it
// changes nothing) and several routes created their own tables. Now each migration below runs once,
// is recorded in schema_migrations, and later requests only pay for one SELECT per server instance.
// Each statement is idempotent, so two instances racing on a cold start is harmless.
//
// Add a migration by appending to the end of MIGRATIONS with a new id. Never edit one that has shipped.

export const MIGRATIONS = [
  { id: '001_base', sql: [
    `CREATE TABLE IF NOT EXISTS users (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       username TEXT UNIQUE NOT NULL,
       password_hash TEXT NOT NULL,
       created_at TIMESTAMPTZ DEFAULT NOW())`,
    `CREATE TABLE IF NOT EXISTS tags (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       name TEXT NOT NULL,
       color TEXT NOT NULL DEFAULT '#6f8db3',
       created_at TIMESTAMPTZ DEFAULT NOW(),
       UNIQUE(user_id, name))`,
    `CREATE TABLE IF NOT EXISTS tasks (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       name TEXT NOT NULL,
       notes TEXT DEFAULT '',
       progress INT DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
       tags TEXT[] DEFAULT '{}',
       priority TEXT CHECK (priority IN ('p1','p2','p3') OR priority IS NULL),
       link TEXT DEFAULT '',
       due DATE,
       due_time TIME,
       history JSONB DEFAULT '[]',
       created_at DATE DEFAULT CURRENT_DATE,
       completed_at DATE,
       repeat_type TEXT NOT NULL DEFAULT 'none' CHECK (repeat_type IN ('none','daily','weekly')),
       repeat_interval INT NOT NULL DEFAULT 1 CHECK (repeat_interval >= 1 AND repeat_interval <= 365),
       week_number INT GENERATED ALWAYS AS (EXTRACT(WEEK FROM created_at)::INT) STORED,
       year_number INT GENERATED ALWAYS AS (EXTRACT(YEAR FROM created_at)::INT) STORED)`,
    `CREATE TABLE IF NOT EXISTS focus_sessions (
       id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       date DATE NOT NULL DEFAULT CURRENT_DATE,
       minutes INT NOT NULL DEFAULT 0,
       completed BOOLEAN DEFAULT FALSE,
       task_name TEXT,
       time_of_day TEXT,
       manual BOOLEAN DEFAULT FALSE,
       created_at TIMESTAMPTZ DEFAULT NOW())`,
    `CREATE TABLE IF NOT EXISTS activity (
       user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       date DATE NOT NULL,
       count INT NOT NULL DEFAULT 0,
       PRIMARY KEY (user_id, date))`,
    `CREATE TABLE IF NOT EXISTS pets (
       user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
       name TEXT NOT NULL DEFAULT '',
       skin TEXT NOT NULL DEFAULT 'bluebird',
       owned TEXT[] NOT NULL DEFAULT '{bluebird}',
       spent_lilies INT NOT NULL DEFAULT 0,
       spent_pearls INT NOT NULL DEFAULT 0,
       created_at TIMESTAMPTZ DEFAULT NOW())`,
  ] },

  { id: '002_columns', sql: [
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS intro_seen BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE tags ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 999`,
    `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_event_id TEXT`,
    `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_etag TEXT`,
    `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS from_google BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_synced_hash TEXT`,
    // when the task was created, to the second (created_at is a plain date); the pearl rules need it
    `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_ts TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
    `CREATE TABLE IF NOT EXISTS google_tokens (
       user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
       refresh_token TEXT NOT NULL, access_token TEXT, expiry TIMESTAMPTZ,
       scope TEXT, sync_token TEXT, connected_at TIMESTAMPTZ DEFAULT NOW())`,
    // things bought for the scene (bird colours stay in `owned`)
    `ALTER TABLE pets ADD COLUMN IF NOT EXISTS decor TEXT[] NOT NULL DEFAULT '{}'`,
  ] },

  { id: '003_indexes', sql: [
    `CREATE INDEX IF NOT EXISTS idx_tasks_user_created ON tasks(user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_tasks_user_progress ON tasks(user_id, progress)`,
    `CREATE INDEX IF NOT EXISTS idx_tasks_user_due ON tasks(user_id, due)`,
    `CREATE INDEX IF NOT EXISTS idx_tasks_google_event ON tasks(user_id, google_event_id)`,
    `CREATE INDEX IF NOT EXISTS idx_focus_user_date ON focus_sessions(user_id, date)`,
    `CREATE INDEX IF NOT EXISTS idx_focus_user_created ON focus_sessions(user_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_tags_user ON tags(user_id)`,
  ] },

  // The economy ledger. Every lily, pearl and task credit is a row; a balance is a SUM. The unique key
  // makes every reward idempotent: the same session or task can never pay twice.
  { id: '004_ledger', sql: [
    `CREATE TABLE IF NOT EXISTS ledger (
       id BIGSERIAL PRIMARY KEY,
       user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       currency TEXT NOT NULL CHECK (currency IN ('lilies','pearls','credit')),
       amount INT NOT NULL,
       reason TEXT NOT NULL,
       ref TEXT NOT NULL,
       day DATE NOT NULL DEFAULT CURRENT_DATE,
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
       UNIQUE (user_id, reason, ref, currency))`,
    `CREATE INDEX IF NOT EXISTS idx_ledger_user_cur ON ledger(user_id, currency)`,
    `CREATE INDEX IF NOT EXISTS idx_ledger_user_day ON ledger(user_id, day)`,
  ] },

  // Everyone keeps what they had: today's balance (old rules: earned minus spent) becomes an opening
  // entry, so nobody loses lilies or pearls when the new rules start. Runs once, ever.
  { id: '005_ledger_opening', sql: [
    `INSERT INTO ledger (user_id, currency, amount, reason, ref, day)
       SELECT u.id, 'lilies',
              GREATEST(0, FLOOR(COALESCE(f.m, 0) * 10 / 60)::int - COALESCE(p.spent_lilies, 0)),
              'opening', 'v2', CURRENT_DATE
       FROM users u
       LEFT JOIN pets p ON p.user_id = u.id
       LEFT JOIN (SELECT user_id, SUM(minutes) AS m FROM focus_sessions GROUP BY user_id) f ON f.user_id = u.id
       WHERE GREATEST(0, FLOOR(COALESCE(f.m, 0) * 10 / 60)::int - COALESCE(p.spent_lilies, 0)) > 0
       ON CONFLICT DO NOTHING`,
    `INSERT INTO ledger (user_id, currency, amount, reason, ref, day)
       SELECT u.id, 'pearls',
              GREATEST(0, FLOOR(COALESCE(t.n, 0) / 3.0)::int - COALESCE(p.spent_pearls, 0)),
              'opening', 'v2', CURRENT_DATE
       FROM users u
       LEFT JOIN pets p ON p.user_id = u.id
       LEFT JOIN (SELECT user_id, COUNT(*) AS n FROM tasks WHERE progress = 100 GROUP BY user_id) t ON t.user_id = u.id
       WHERE GREATEST(0, FLOOR(COALESCE(t.n, 0) / 3.0)::int - COALESCE(p.spent_pearls, 0)) > 0
       ON CONFLICT DO NOTHING`,
  ] },
]

// Apply anything not yet recorded. `q` is anything with .query(text, params): the pool, or a test client.
export async function migrate(q) {
  await q.query(`CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
  const { rows } = await q.query(`SELECT id FROM schema_migrations`)
  const done = new Set(rows.map(r => r.id))
  const ran = []
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue
    for (const stmt of m.sql) await q.query(stmt)
    await q.query(`INSERT INTO schema_migrations (id) VALUES ($1) ON CONFLICT DO NOTHING`, [m.id])
    ran.push(m.id)
  }
  return ran
}

// Once per server instance. A failure clears the cache so the next request tries again.
let ready = null
export function ensureSchema() {
  if (!ready) ready = migrate(sql).catch(e => { ready = null; throw e })
  return ready
}
