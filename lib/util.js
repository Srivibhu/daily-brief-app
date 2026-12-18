import DOMPurify from 'dompurify'
// ── Dates ─────────────────────────────────────────────────────────────────────
export function dateStr(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}
export const todayStr = () => dateStr(new Date())

export function isoWeekYear(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - day)
  const jan1 = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  return { week: Math.ceil((((date - jan1) / 86400000) + 1) / 7), year: date.getUTCFullYear() }
}

export function fmtMins(mins) {
  const h = Math.floor(mins / 60), m = mins % 60
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}

// ── Task helpers ──────────────────────────────────────────────────────────────
export const statusOf = t => (t.progress === 100 ? 'done' : t.progress > 0 ? 'inprog' : 'todo')
export const progColor = p =>
  p === 100 ? 'var(--green)'
  : p >= 50 ? 'var(--m-main)'
  : p > 0 ? 'var(--amber)'
  : 'var(--dim)'

export const PRIORITY_CYCLE = [null, 'p1', 'p2', 'p3']
export const PRIORITY_LABELS = { p1: 'P1 High', p2: 'P2 Med', p3: 'P3 Low' }
export const PRIORITY_SORT = { p1: 0, p2: 1, p3: 2, null: 3 }

export function urgencyInfo(due) {
  if (!due) return null
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const diff = Math.round((new Date(due + 'T00:00:00') - today) / 864e5)
  if (diff < 0) return { cls: 'u-overdue', num: Math.abs(diff), label: diff === -1 ? 'Yesterday' : `${Math.abs(diff)}d over`, color: 'var(--red)', diff }
  if (diff === 0) return { cls: 'u-today', num: null, label: 'Today', color: 'var(--amber)', diff }
  if (diff <= 3) return { cls: 'u-soon', num: diff, label: diff === 1 ? 'Tomorrow' : `${diff}d left`, color: 'var(--orange)', diff }
  if (diff <= 7) return { cls: 'u-upcoming', num: diff, label: `${diff}d left`, color: 'var(--blue)', diff }
  return { cls: 'u-later', num: diff, label: `${diff}d left`, color: 'var(--sub)', diff }
}

export function accentColor(t) {
  if (t.priority === 'p1') return 'var(--red)'
  if (t.priority === 'p2') return 'var(--amber)'
  if (t.priority === 'p3') return 'var(--blue)'
  const u = urgencyInfo(t.due)
  return u ? u.color : 'transparent'
}

// ── Notes (rich text stored as HTML) ──────────────────────────────────────────
export function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
}

// Remove scripts / event handlers / javascript: URLs from stored note HTML
// Notes are rich text typed in the app. Only simple formatting survives; links must be http(s).
const NOTE_TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'strike', 'br', 'p', 'div', 'span', 'ul', 'ol', 'li', 'a', 'code', 'pre', 'blockquote', 'h1', 'h2', 'h3']
export function sanitizeHtml(html) {
  if (typeof window === 'undefined') return ''
  return DOMPurify.sanitize(html || '', { ALLOWED_TAGS: NOTE_TAGS, ALLOWED_ATTR: ['href', 'target', 'rel'], ALLOWED_URI_REGEXP: /^(?:https?:|mailto:)/i })
}
// a task link is only ever a plain web link
export function safeHref(link) {
  if (!link) return null
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(link) ? link : 'https://' + link); return /^https?:$/.test(u.protocol) ? u.href : null } catch { return null }
}

export const TIPS = [
  'Start with your hardest task while energy is highest.',
  'Break big tasks into 25-minute focused sprints.',
  'Done is better than perfect — ship and iterate.',
  'Single-task focus beats multitasking every time.',
  'A 5-min walk resets focus better than coffee.',
  'Review what you finished today — wins compound.',
  'Set a clear finish line before you start a task.',
]
export const PRESET_COLORS = ['#6f8db3', '#9a8cc4', '#c98aa8', '#c47a72', '#d08a63', '#c49a55', '#6c9a7c', '#5f9c9c', '#7fa6b8', '#8a8f99']

// ── Category colours ──────────────────────────────────────────────────────────
// Eight hues that stay distinct from each other on parchment and at night. Leaf green is left out on purpose:
// on the board green means "done" and "go".
export const UNSORTED_COLOR = '#9a8a70'
export const CATEGORY_PALETTE = ['#4f86b8', '#8d6cb8', '#c0587a', '#cf7440', '#bf9a2e', '#3d9a92', '#b4574b', '#6b7d96']

function rgbOf(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const isGrey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) < 24
const rgbDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

// One colour per category, in order. A tag keeps the colour the user picked unless it is grey or too close to a
// category already shown, in which case it takes the next palette colour nobody is using.
export function categoryColors(names, tags) {
  const used = []
  const out = {}
  const free = () => CATEGORY_PALETTE.find(c => !used.some(u => rgbDist(u, rgbOf(c)) < 28))
  names.forEach((name, i) => {
    if (name === 'Unsorted') { out[name] = UNSORTED_COLOR; return }   // no tag: a neutral, so it never competes with a real category
    const picked = rgbOf((tags.find(g => g.name === name) || {}).color)
    const ok = picked && !isGrey(picked) && !used.some(u => rgbDist(u, picked) < 28)
    const hex = ok ? '#' + picked.map(v => v.toString(16).padStart(2, '0')).join('') : (free() || CATEGORY_PALETTE[i % CATEGORY_PALETTE.length])
    used.push(rgbOf(hex)); out[name] = hex
  })
  return out
}

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    // x-client-date: the user's own calendar day, so daily reward caps roll over at their midnight
    headers: { 'Content-Type': 'application/json', 'x-client-date': todayStr(), ...(opts.headers || {}) },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  if (res.status === 204) return null
  return res.json()
}
