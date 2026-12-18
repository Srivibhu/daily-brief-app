import { withAuth } from '../../../lib/auth'
import { sql } from '../../../lib/db'

export default withAuth(async function handler(req, res) {
  // the password hash stays in the database; only whether there is one leaves it
  const { rows } = await sql`
    SELECT id, username, created_at, google_id IS NOT NULL AS has_google,
           COALESCE(password_hash, '') <> '' AS has_password, intro_seen
    FROM users WHERE id = ${req.userId} LIMIT 1`
  const user = rows[0]
  if (!user) return res.status(404).json({ error: 'User not found' })
  return res.status(200).json({ user: {
    id: user.id,
    username: user.username,
    created_at: user.created_at,
    isGoogleOnly: user.has_google && !user.has_password,
    introSeen: !!user.intro_seen,
  } })
})
