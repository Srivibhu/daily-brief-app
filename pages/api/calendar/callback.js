import jwt from 'jsonwebtoken'
import { getUserFromRequest } from '../../../lib/auth'
import { oauthClient, calRedirectUri, saveTokens } from '../../../lib/googlecal'

// GET ?code&state — Google redirects here after the user grants calendar access.
export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()

  const { code, state, error } = req.query
  if (error) return res.redirect(302, '/dashboard?calendar=denied')
  if (!code) return res.redirect(302, '/dashboard?calendar=denied')

  const userId = getUserFromRequest(req)
  if (!userId) return res.redirect(302, '/login')

  // Verify the signed state matches this session
  try {
    const payload = jwt.verify(state, process.env.JWT_SECRET)
    if (payload.sub !== userId || payload.k !== 'cal') throw new Error('state mismatch')
  } catch {
    return res.redirect(302, '/dashboard?calendar=badstate')
  }

  try {
    const client = oauthClient(calRedirectUri(req))
    const { tokens } = await client.getToken(code)
    if (!tokens.refresh_token) {
      // Google only returns a refresh_token on first consent; prompt:consent
      // should force one. If missing, ask the user to retry.
      return res.redirect(302, '/dashboard?calendar=norefresh')
    }
    await saveTokens(userId, {
      refresh_token: tokens.refresh_token,
      access_token: tokens.access_token,
      expiry_date: tokens.expiry_date,
      scope: tokens.scope,
    })
  } catch (e) {
    console.error('calendar callback', e)
    return res.redirect(302, '/dashboard?calendar=failed')
  }

  res.redirect(302, '/dashboard?calendar=connected')
}
