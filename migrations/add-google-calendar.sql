-- Google Calendar two-way sync
-- Run once in the Neon SQL Editor (safe to re-run).

-- Per-user Google Calendar credentials. refresh_token and access_token are
-- stored ENCRYPTED (AES-256-GCM) by the app, never as plaintext.
CREATE TABLE IF NOT EXISTS google_tokens (
  user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token TEXT NOT NULL,        -- encrypted blob
  access_token  TEXT,                 -- encrypted blob (short-lived cache)
  expiry        TIMESTAMPTZ,          -- when access_token expires
  scope         TEXT,
  sync_token    TEXT,                 -- Google incremental events syncToken
  connected_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Map a task to the Google Calendar event that mirrors it.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_event_id TEXT;   -- linked event id
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS google_etag     TEXT;   -- last-seen etag
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS from_google     BOOLEAN DEFAULT FALSE; -- originated as a Google event

CREATE INDEX IF NOT EXISTS idx_tasks_google_event ON tasks(user_id, google_event_id);
