import { withAuth } from '../../../lib/auth'
import { disconnect } from '../../../lib/googlecal'

export default withAuth(async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  try {
    await disconnect(req.userId)
    return res.status(200).json({ ok: true })
  } catch (e) {
    console.error(e)
    return res.status(500).json({ error: 'Could not disconnect' })
  }
})
