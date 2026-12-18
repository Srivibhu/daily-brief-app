import { withAuth } from '../../lib/auth'
import { sql, withTx } from '../../lib/db'
import { skinById, isSkin } from '../../lib/shop'
import { snapshot, purchase, clientDay, ShopError } from '../../lib/ledger'

// The pet's identity and the shop. Balances come from the ledger (lib/ledger.js); the pets row holds
// only the name, the worn skin and what's owned.
//   GET                 -> pet + balances + today's progress (one query; reads write nothing)
//   PATCH { name }      -> rename        PATCH { skin } -> wear an owned skin
//   POST  { buy: id }   -> buy a bird colour or a piece of the scene

export default withAuth(async function handler(req, res) {
  try {
    const userId = req.userId, day = clientDay(req)

    if (req.method === 'GET') return res.status(200).json(await snapshot(sql, userId, day))

    if (req.method === 'PATCH') {
      const { name, skin } = req.body || {}
      if (name !== undefined) {
        const n = String(name).trim().slice(0, 24)
        await sql`INSERT INTO pets (user_id, name) VALUES (${userId}, ${n})
                  ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name`
      }
      if (skin !== undefined) {
        if (!isSkin(skin)) return res.status(400).json({ error: 'Unknown colour' })
        await sql`INSERT INTO pets (user_id) VALUES (${userId}) ON CONFLICT (user_id) DO NOTHING`
        const { rowCount } = await sql`UPDATE pets SET skin = ${skin} WHERE user_id = ${userId} AND ${skin} = ANY(owned)`
        if (!rowCount) return res.status(400).json({ error: "You don't own that colour yet" })
      }
      return res.status(200).json(await snapshot(sql, userId, day))
    }

    if (req.method === 'POST') {
      const id = req.body?.buy
      if (typeof id !== 'string') return res.status(400).json({ error: 'Unknown item' })
      let item
      try { item = await withTx(c => purchase(c, userId, id, day)) }
      catch (e) { if (e instanceof ShopError) return res.status(e.status).json({ error: e.message }); throw e }
      return res.status(200).json({ ...(await snapshot(sql, userId, day)), bought: isSkin(id) ? skinById(id).name : item.name })
    }

    return res.status(405).end()
  } catch (error) {
    console.error(error)
    return res.status(500).json({ error: 'Something went wrong' })
  }
})
