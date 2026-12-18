import { useEffect, useRef, useState } from 'react'
import { SKINS, DECOR, DECOR_GROUPS, EARN } from '../lib/shop'
import { DECOR_VIEW, drawOne } from '../lib/decor'
import { useTheme } from '../lib/theme'
import { PetPortrait } from './PetCard'
import { LilyIcon, PearlIcon } from './Wallet'

// The shop: water lilies (focus) and pearls (finished tasks) buy bird colours and pieces of the scene.
// Lives as a tab of the pet panel. What you own shows up behind the whole app (lib/decor.js).

// a little window onto the real scene art with the item drawn in it, so you know what you're buying
const imgs = {}
const loadImg = src => imgs[src] || (imgs[src] = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src }))
function DecorPreview({ id, theme }) {
  const ref = useRef(null)
  const when = DECOR.find(d => d.id === id)?.when
  const night = when === 'night' || (when === 'always' && theme === 'dark')
  useEffect(() => {
    let live = true
    loadImg(night ? '/scene/night.webp' : '/scene/day.webp').then(img => {
      const cv = ref.current, v0 = DECOR_VIEW[id]
      if (!live || !cv || !img || !v0) return
      // widen or heighten the item's window to the card's 3:2 shape, kept inside the picture
      let { x, y, w, h } = v0
      if (w / h < 1.5) { const nw = h * 1.5; x -= (nw - w) / 2; w = nw } else { const nh = w / 1.5; y -= (nh - h) / 2; h = nh }
      x = Math.max(0, Math.min(img.naturalWidth - w, x)); y = Math.max(0, Math.min(img.naturalHeight - h, y))
      const v = { x, y, w, h }
      const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, k = Math.min(W / v.w, H / v.h)
      const ox = (W - v.w * k) / 2, oy = (H - v.h * k) / 2
      ctx.imageSmoothingEnabled = false
      ctx.clearRect(0, 0, W, H)
      ctx.drawImage(img, v.x, v.y, v.w, v.h, ox, oy, v.w * k, v.h * k)
      ctx.save(); ctx.translate(ox, oy); ctx.scale(k, k); ctx.translate(-v.x, -v.y)
      drawOne(ctx, id, 14, night); ctx.restore()
    })
    return () => { live = false }
  }, [id, night])
  return <canvas ref={ref} className="shop-prev" width={132} height={88} aria-hidden="true" />
}

const Price = ({ price }) => <>
  {price.lilies > 0 && <span className="w-item"><LilyIcon />{price.lilies}</span>}
  {price.pearls > 0 && <span className="w-item"><PearlIcon />{price.pearls}</span>}
</>

export default function ShopBody({ pet, petData, onBuy, onWear, calm = false, onCalm }) {
  const [tab, setTab] = useState('birds')
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const theme = useTheme()

  const d = { lilies: 0, pearls: 0, owned: ['bluebird'], decor: [], skin: 'bluebird', pearlProgress: 0, liliesToday: 0, liliesCap: EARN.liliesPerDay, pearlsToday: 0, pearlsCap: EARN.pearlsPerDay, ...(petData || {}) }
  // show the bird as it looks now; before it hatches, show the grown-up colours so you know what you're buying
  const stage = pet.idx >= 2 ? pet.stage.key : 'adult'
  const afford = p => d.lilies >= p.lilies && d.pearls >= p.pearls

  async function act(fn, id) {
    setBusy(id); setMsg(null)
    const r = await fn(id)
    setBusy(null)
    if (r?.error) setMsg({ ok: false, text: r.error })
    else if (r?.bought) setMsg({ ok: true, text: `${r.bought} is yours.` })
  }

  const tabs = [['birds', 'Birds'], ...DECOR_GROUPS.filter(g => DECOR.some(x => x.group === g.id)).map(g => [g.id, g.name])]
  const items = DECOR.filter(x => x.group === tab)

  return (
    <div className="shop-body">
      <div className="shop-wallet">
        <p><LilyIcon /> <b>1 lily</b> for each finished focus block of {EARN.focusMinMinutes}+ minutes. Today: <b>{d.liliesToday}/{d.liliesCap}</b>.</p>
        <p><PearlIcon /> <b>1 bag of pearls</b> for every {EARN.tasksPerPearl} tasks you finish: <b>{d.pearlProgress}/{EARN.tasksPerPearl}</b> toward the next, up to {d.pearlsCap} a day.</p>
        <small>Manual logs, and tasks finished within {EARN.taskMinAgeMin} minutes of creating them, don't count.</small>
      </div>
      {msg && <p className={`acct-msg${msg.ok ? ' ok' : ''}`} role="status">{msg.text}</p>}
      <div className="shop-tabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`shop-tab${tab === k ? ' on' : ''}`} onClick={() => { setTab(k); setMsg(null) }}>{l}</button>)}
      </div>

      {tab === 'birds' && (
        <ul className="shop-grid">
          {SKINS.map(sk => {
            const owned = d.owned.includes(sk.id), wearing = d.skin === sk.id
            return (
              <li key={sk.id} className={`shop-item${wearing ? ' wearing' : ''}`}>
                <div className="shop-art"><PetPortrait stage={stage} mood="content" skin={sk.id} scale={4} /></div>
                <div className="shop-name">{sk.name}</div>
                <div className="shop-price">{owned ? <span>Owned</span> : !sk.price.lilies && !sk.price.pearls ? <span>Free</span> : <Price price={sk.price} />}</div>
                {wearing ? <button className="btn shop-btn" disabled>Wearing</button>
                  : owned ? <button className="btn shop-btn ghost" disabled={busy === sk.id} onClick={() => act(onWear, sk.id)}>Wear</button>
                  : <button className="btn shop-btn" disabled={!afford(sk.price) || busy === sk.id} onClick={() => act(onBuy, sk.id)} title={afford(sk.price) ? '' : 'Not enough yet'}>{busy === sk.id ? '…' : 'Buy'}</button>}
              </li>
            )
          })}
        </ul>
      )}

      {tab !== 'birds' && (
        <ul className="shop-grid shop-decor">
          {items.map(it => {
            const owned = d.decor.includes(it.id)
            return (
              <li key={it.id} className={`shop-item${owned ? ' wearing' : ''}`}>
                {it.id === 'gilt' ? <div className="shop-prev shop-gilt" aria-hidden="true"><span>Quests</span></div> : <DecorPreview id={it.id} theme={theme} />}
                <div className="shop-name">{it.name}{it.when !== 'always' && <small className="shop-when"> {it.when} only</small>}</div>
                <p className="shop-blurb">{it.blurb}</p>
                <div className="shop-price">{owned ? <span>In your scene</span> : <Price price={it.price} />}</div>
                {owned ? <button className="btn shop-btn" disabled>Owned</button>
                  : <button className="btn shop-btn" disabled={!afford(it.price) || busy === it.id} onClick={() => act(onBuy, it.id)} title={afford(it.price) ? '' : 'Not enough yet'}>{busy === it.id ? '…' : 'Buy'}</button>}
              </li>
            )
          })}
        </ul>
      )}

      {onCalm && (
        <label className="shop-calm">
          <input type="checkbox" checked={calm} onChange={e => onCalm(e.target.checked)} />
          <span>Calm scene: hold everything you've bought still (this device only)</span>
        </label>
      )}
    </div>
  )
}
