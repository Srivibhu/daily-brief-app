import { P, pxRect, grid, render, put, nightify } from './critters'

// The things you buy for the scene, drawn on the same 3-art-pixel grid as everything else (art
// coordinates, 1376 × 768). Each item is one small function; owning it switches it on. The whole set
// stays under ~45 tiny sprites, draws nothing when nothing is owned, and freezes in "calm" mode.
//
//   setDecor({ owned, calm })   what the player owns / whether to hold still (SceneBackdrop redraws)
//   createDecor().draw(ctx, f, dark, still)   called once per frame by the scene
//   drawOne(ctx, id, f, dark)   one item, for the shop's little previews
//   DECOR_VIEW[id]              the patch of art each item lives in (the preview crops to it)

let state = { owned: new Set(), calm: false }
export function setDecor({ owned = [], calm = false } = {}) {
  state = { owned: new Set(owned), calm: !!calm }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('db-scene'))
}

const hash = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
const col = (hex, dark) => dark ? nightify(hex) : hex
const sw = (f, still, rate, ph = 0, amp = 1) => still ? 0 : Math.sin(f / rate + ph) * amp

// ── sprites ───────────────────────────────────────────────────────────────────
const cache = {}
const sprite = (key, rows, pal, dark) => { const k = key + (dark ? ':n' : ':d'); return cache[k] || (cache[k] = render(grid(rows, pal), dark)) }

const KOI = ['.oowok', 'toowoo', '.oowo.']
const KOI_PAL = [{ o: '#ea7a35', t: '#c75a22', w: '#f6efe6', k: '#2a1a12' }, { o: '#f3ece0', t: '#d8cfc0', w: '#e0662c', k: '#2a1a12' }]
const DUCK = ['.....gg.', '...wwggo', 'wwwwwww.', 'wwwwwww.', '.wwwww..']
const DUCK_PAL = { w: '#f3ecdc', g: '#3f7f4a', o: '#e89a2e' }
const DUCKLING = ['...yy', 'yyyyo', 'yyyy.', '.yy..']
const DUCKLING_PAL = { y: '#f6d85a', o: '#e89a2e' }
const CAT_PAL = { o: '#d38b3c', d: '#9a5a22', w: '#f2d3a2', n: '#e08a8a', e: '#1f1a14', c: '#9a5a22' }
const catRows = ({ blink = false, tail = 0 } = {}) => [
  '.o...o......',
  '.oo.oo......',
  '.ooooo......',
  blink ? '.occcco.....' : '.oeooeo.....',
  '.oonoo......',
  '..ooooo.....',
  '..oooooo....',
  '.owwooooo...',
  tail ? '.owwooooood.' : '.owwoooooo..',
  tail ? '.ooooooooo.d' : '.oooooooood.',
  '..ooo.oooo..',
]

// ── the items ─────────────────────────────────────────────────────────────────
const FLOWERS = [[236, 682], [252, 694], [270, 676], [288, 690], [304, 680], [318, 698], [226, 700], [262, 706], [296, 704], [330, 688], [244, 668], [312, 664], [1018, 752], [1042, 760], [1068, 750], [1092, 758], [1114, 752], [1138, 760]]
const FLOWER_COLS = ['#e0523f', '#f4d34a', '#fbf6ea', '#ec8fb5', '#9a7be0']
const PADS = [[372, 724], [392, 748], [668, 762], [850, 764], [1060, 728], [1140, 716]]
const FLIES = [[90, 610, 46, 26], [250, 570, 40, 22], [1230, 690, 44, 24], [1310, 640, 36, 24]]
const WING = ['#f08a3c', '#f2d24a', '#8ab6f0', '#e87ab0']
const DRAGON = [[760, 640], [880, 655], [690, 650]]
const LANTERN_COLS = ['#d9483b', '#e8963a', '#f0cf4a', '#4aa6a0', '#c25e9b', '#e8963a']

function glow(ctx, x, y, a) {
  for (const [r, k] of [[16, 1], [10, 1.7], [5, 2.6]]) {
    ctx.fillStyle = `rgba(255,205,120,${a * k / 2.6})`
    for (let dy = -r; dy <= r; dy += P) for (let dx = -r; dx <= r; dx += P) if (dx * dx + dy * dy <= r * r && dx * dx + dy * dy > (r - 6) * (r - 6)) pxRect(ctx, x + dx, y + dy)
  }
}

const ITEMS = {
  wildflowers: { when: 'always', view: { x: 200, y: 640, w: 150, h: 80 }, draw(ctx, f, dark, still) {
    FLOWERS.forEach(([x, y], i) => {
      const dx = Math.round(sw(f, still, 11, i * 1.3)) * P
      ctx.fillStyle = col('#4f8a2e', dark); pxRect(ctx, x, y + 3, P, 6)
      const c = FLOWER_COLS[i % FLOWER_COLS.length]
      ctx.fillStyle = col(c, dark)
      pxRect(ctx, x - P + dx, y); pxRect(ctx, x + P + dx, y); pxRect(ctx, x + dx, y - P); pxRect(ctx, x + dx, y + P)
      ctx.fillStyle = col(c === '#f4d34a' ? '#e0883a' : '#f6d65a', dark); pxRect(ctx, x + dx, y)
    })
  } },

  lanterns: { when: 'always', view: { x: 1100, y: 380, w: 170, h: 70 }, draw(ctx, f, dark, still) {
    const x0 = 1128, x1 = 1244, y0 = 404, sag = 9, mid = (x0 + x1) / 2, half = (x1 - x0) / 2
    const yAt = x => y0 + sag * (1 - ((x - mid) / half) ** 2)
    ctx.fillStyle = col('#5a4630', dark)
    for (let x = x0; x <= x1; x += P) pxRect(ctx, x, yAt(x))
    LANTERN_COLS.forEach((c, i) => {
      const x = x0 + 6 + i * 21, y = yAt(x) + 3, s = Math.round(sw(f, still, 16, i, 1)) * P
      ctx.fillStyle = col('#3a2a1c', dark); pxRect(ctx, x + s - 3, y, 9, 3)
      ctx.fillStyle = c; pxRect(ctx, x + s - 3, y + 3, 9, 12)                       // the paper stays bright: it's its own light
      ctx.fillStyle = 'rgba(255,240,200,0.6)'; pxRect(ctx, x + s, y + 6, 3, 3)
      if (dark) glow(ctx, x + s + 1, y + 9, 0.3 + 0.06 * Math.sin(f / 7 + i))
    })
  } },

  butterflies: { when: 'day', view: { x: 20, y: 540, w: 300, h: 170 }, draw(ctx, f, dark, still) {
    FLIES.forEach(([bx, by, A, B], i) => {
      const t = (still ? 40 : f) * 0.05, ph = i * 1.9
      const x = bx + Math.sin(t * 0.8 + ph) * A + Math.sin(t * 2.3 + ph) * 6, y = by + Math.sin(t * 1.3 + ph * 1.7) * B
      const open = still || (f + i * 2) % 6 < 3
      ctx.fillStyle = WING[i]
      if (open) { pxRect(ctx, x - 6, y - 3, 6, 6); pxRect(ctx, x + 3, y - 3, 6, 6) } else pxRect(ctx, x - 3, y - 3, 3, 6)
      ctx.fillStyle = '#3a2a1c'; pxRect(ctx, x, y - 3, 3, 9)
    })
  } },

  blossoms: { when: 'always', view: { x: 340, y: 690, w: 120, h: 78 }, draw(ctx, f, dark, still) {
    PADS.forEach(([cx, cy], i) => {
      const bob = Math.round(sw(f, still, 18, i * 2)) * P, y0 = cy + bob
      for (let dy = -6; dy <= 6; dy += P) {
        const hw = Math.round(12 * Math.sqrt(1 - (dy / 7) ** 2))
        ctx.fillStyle = col(dy < 0 ? '#79b04e' : '#4c8833', dark); pxRect(ctx, cx - hw, y0 + dy, hw * 2, P)
      }
      ctx.fillStyle = col('#1f3d17', dark); pxRect(ctx, cx + 6, y0, 6, P)           // the notch
      ctx.fillStyle = col(i % 2 ? '#fde0ea' : '#f1a9c0', dark)
      pxRect(ctx, cx - 3, y0 - 6); pxRect(ctx, cx + 3, y0 - 6); pxRect(ctx, cx, y0 - 9); pxRect(ctx, cx, y0 - 3)
      ctx.fillStyle = col('#f6d65a', dark); pxRect(ctx, cx, y0 - 6)
    })
  } },

  dragonflies: { when: 'day', view: { x: 700, y: 585, w: 200, h: 133 }, draw(ctx, f, dark, still) {
    DRAGON.forEach(([bx, by], i) => {
      const ff = still ? 30 : f, dart = (ff + i * 13) % 40 < 3 ? 12 : 0
      const x = bx + Math.sin(ff / 17 + i * 2) * 28 + dart, y = by + Math.sin(ff / 11 + i * 3) * 8
      const dir = Math.cos(ff / 17 + i * 2) >= 0 ? 1 : -1, w = ff % 2 ? -3 : 0
      ctx.fillStyle = '#2f8aa8'; pxRect(ctx, x, y, 18, P)
      ctx.fillStyle = '#16384a'; pxRect(ctx, dir > 0 ? x + 18 : x - 3, y)
      ctx.fillStyle = 'rgba(246,252,255,0.95)'; pxRect(ctx, x + 3, y - 6 + w, 6, 6); pxRect(ctx, x + 9, y - 6 + w, 6, 6)
    })
  } },

  koi: { when: 'always', view: { x: 640, y: 650, w: 210, h: 140 }, draw(ctx, f, dark, still) {
    ;[0, 1].forEach(i => {
      const ph = i * 3.1, ff = still ? 20 : f, a = ff / 50 + ph
      const x = 770 + Math.sin(a) * 150, y = 706 + Math.sin(ff / 37 + ph) * 4 + i * 6
      const sp = sprite('koi' + i, KOI, KOI_PAL[i], dark)
      ctx.globalAlpha = 0.88; put(ctx, sp, x, y, Math.cos(a) < 0); ctx.globalAlpha = 1
    })
  } },

  ducks: { when: 'always', view: { x: 1000, y: 672, w: 170, h: 70 }, draw(ctx, f, dark, still) {
    const a = (still ? 30 : f) / 90, lead = 1075 + 55 * Math.sin(a), dir = Math.cos(a) >= 0 ? 1 : -1, y = 697
    const mom = sprite('duck', DUCK, DUCK_PAL, dark), kid = sprite('duckling', DUCKLING, DUCKLING_PAL, dark)
    const rip = i => { ctx.fillStyle = dark ? 'rgba(170,200,240,0.28)' : 'rgba(255,255,255,0.5)'; pxRect(ctx, lead - dir * i * 18 - 3, y + 15, 24, P) }
    ;[0, 1, 2, 3].forEach(i => {
      const b = Math.round(sw(f, still, 9, i * 1.7)) * P, x = lead - dir * i * 20 - (dir < 0 ? 0 : 0)
      rip(i); put(ctx, i ? kid : mom, x, y + (i ? 3 : 0) + b, dir < 0)
    })
  } },

  clouds: { when: 'day', view: { x: 480, y: 20, w: 400, h: 130 }, draw(ctx, f, dark, still) {
    ;[[30, 66, 0.25, 0], [64, 48, 0.18, 400], [112, 40, 0.12, 700]].forEach(([y, W, sp, off], i) => {
      const span = 900 + W, x = 330 + ((((still ? 200 + i * 260 : f * sp) + off) % span) - W)
      ctx.fillStyle = 'rgba(255,255,255,0.93)'
      pxRect(ctx, x + W * 0.25, y, W * 0.3, 3); pxRect(ctx, x + W * 0.1, y + 3, W * 0.7, 3)
      pxRect(ctx, x, y + 6, W, 6); pxRect(ctx, x + 3, y + 12, W - 6, 3)
      ctx.fillStyle = 'rgba(206,224,236,0.9)'; pxRect(ctx, x + 3, y + 12, W - 6, 3)
    })
  } },

  balloon: { when: 'day', view: { x: 690, y: 50, w: 140, h: 100 }, draw(ctx, f, dark, still) {
    const cx = 760 + (still ? 0 : Math.sin(f / 160) * 40), cy = 90 + (still ? 0 : Math.sin(f / 60) * 4)
    const prof = [2, 4, 6, 7, 8, 8, 7, 6, 5, 3]
    prof.forEach((n, r) => {
      for (let c = -n; c < n; c++) { ctx.fillStyle = (c + 20) % 4 < 2 ? '#d9503f' : '#f4e6c4'; pxRect(ctx, cx + c * P, cy + r * P, P, P) }
    })
    ctx.fillStyle = '#5a4630'; pxRect(ctx, cx - 6, cy + 30, P, 6); pxRect(ctx, cx + 3, cy + 30, P, 6)
    ctx.fillStyle = '#9a6b3a'; pxRect(ctx, cx - 6, cy + 36, 12, 6)
  } },

  shooting: { when: 'night', view: { x: 380, y: 0, w: 480, h: 120 }, draw(ctx, f, dark, still) {
    const k = still ? 0 : Math.floor(f / 110), t = still ? 5 : f % 110
    if (t > 9) return
    const sx = 380 + hash(k, 1) * 800, sy = 12 + hash(k, 2) * 70
    for (let i = 0; i < 7; i++) {
      const tt = t - i * 0.5; if (tt < 0) continue
      ctx.fillStyle = `rgba(255,255,240,${0.95 - i * 0.13})`; pxRect(ctx, sx + tt * 9, sy + tt * 4.5)
    }
  } },

  aurora: { when: 'night', view: { x: 340, y: 0, w: 560, h: 110 }, draw(ctx, f, dark, still) {
    const ff = still ? 20 : f
    for (let x = 340; x < 1230; x += 6) {
      const base = 22 + Math.sin(x / 70 + ff / 50) * 10 + Math.sin(x / 23 - ff / 30) * 4
      const h = 26 + Math.sin(x / 90 + ff / 70) * 10, m = (Math.sin(x / 160 + ff / 90) + 1) / 2
      const rgb = `${Math.round(120 + 50 * m)},${Math.round(235 - 105 * m)},${Math.round(170 + 70 * m)}`
      ;[0.42, 0.3, 0.19, 0.09].forEach((a, r) => { ctx.fillStyle = `rgba(${rgb},${a})`; pxRect(ctx, x, base + r * (h / 4), 6, h / 4) })
    }
  } },

  cat: { when: 'always', view: { x: 1280, y: 440, w: 96, h: 90 }, draw(ctx, f, dark, still) {
    const blink = !still && f % 64 < 3, tail = !still && f % 44 < 5
    const sp = sprite(`cat${blink ? 'b' : ''}${tail ? 't' : ''}`, catRows({ blink, tail }), CAT_PAL, dark)
    put(ctx, sp, 1318, 469, false)
  } },
}

// patch of art each item lives in (used to crop the shop previews)
export const DECOR_VIEW = Object.fromEntries(Object.entries(ITEMS).map(([id, it]) => [id, it.view]))
export const drawOne = (ctx, id, f, dark) => ITEMS[id]?.draw(ctx, f, dark, false)
// the pieces that only exist at one time of day, so the shop can say so
export const DECOR_WHEN = Object.fromEntries(Object.entries(ITEMS).map(([id, it]) => [id, it.when]))

// sky first, then water, then the garden, so nearer things sit on top
const ORDER = ['aurora', 'shooting', 'clouds', 'balloon', 'koi', 'blossoms', 'ducks', 'dragonflies', 'wildflowers', 'butterflies', 'lanterns', 'cat']

export function createDecor() {
  return {
    draw(ctx, f, dark, still) {
      if (!state.owned.size) return
      const hold = still || state.calm
      for (const id of ORDER) {
        if (!state.owned.has(id)) continue
        const w = ITEMS[id].when
        if ((w === 'day' && dark) || (w === 'night' && !dark)) continue
        ITEMS[id].draw(ctx, f, dark, hold)
      }
    },
  }
}
