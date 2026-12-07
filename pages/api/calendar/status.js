import { withAuth } from '../../../lib/auth'
import { isConnected } from '../../../lib/googlecal'

export default withAuth(async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  try { return res.status(200).json({ connected: await isConnected(req.userId) }) }
  catch { return res.status(200).json({ connected: false }) }
})
