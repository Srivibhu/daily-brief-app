import jwt from 'jsonwebtoken'
import { getUserFromRequest } from '../../../lib/auth'
import { oauthClient, calRedirectUri, CAL_SCOPES } from '../../../lib/googlecal'

// GET — build the Google authorization URL for calendar access and redirect.
// Separate from login: offline access + consent so Google returns a refresh token.
export default function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  const userId = getUserFromRequest(req)
  if (!userId) return res.redirect(302, '/login')

  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.redirect(302, '/dashboard?calendar=config')
  }

  // Signed state ties the callback to this session (CSRF guard).
  const state = jwt.sign({ sub: userId, k: 'cal' }, process.env.JWT_SECRET, { expiresIn: '10m' })

  const client = oauthClient(calRedirectUri(req))
  const url = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',            // force a refresh_token every time
    scope: CAL_SCOPES,
    include_granted_scopes: true,
    state,
  })
  res.redirect(302, url)
}
