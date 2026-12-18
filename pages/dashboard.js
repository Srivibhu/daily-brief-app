import { useState, useEffect, useRef, useSyncExternalStore } from 'react'
import { useRouter } from 'next/router'
import CategoryStacks from '../components/CategoryStacks'
import TaskDetail from '../components/TaskDetail'
import FocusTab from '../components/FocusTab'
import CalendarTab from '../components/CalendarTab'
import AnalyticsTab from '../components/AnalyticsTab'
import AddTaskSheet from '../components/AddTaskSheet'
import PixelIcon from '../components/PixelIcon'
import { PearlMeter } from '../components/Wallet'
import TagModal from '../components/TagModal'
import AccountModal from '../components/AccountModal'
import PetPanel, { PetPortrait } from '../components/PetCard'
import { FocusHud } from '../components/Hud'
import EverfallIntro, { DogSpot } from '../components/EverfallIntro'
import { computePet, setPetState, petReact, MOODS } from '../lib/pet'
import { useTheme, setTheme } from '../lib/theme'
import { markIntroSeen, REPLAY_FROM, PANELS } from '../lib/intro'
import { setScenePan } from '../components/SceneBackdrop'
import { setDecor } from '../lib/decor'
import { TASKS_PER_PEARL } from '../lib/shop'
import { useTimer } from '../lib/useTimer'
import { useReminders } from '../lib/useReminders'
import { api, todayStr, statusOf, urgencyInfo, categoryColors, PRIORITY_SORT } from '../lib/util'

// categoryOf: first tag wins; falls back to 'Unsorted'
const categoryOf = t => (t.tags || [])[0] || 'Unsorted'
const PAGES = ['tasks', 'focus', 'calendar', 'analytics']
const mmss = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

// phone layout = the swipeable pager (kept in step with the CSS breakpoint)
const PHONE_Q = '(max-width: 699px)'
function useMedia(q) {
  return useSyncExternalStore(cb => { const m = window.matchMedia(q); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) },
    () => window.matchMedia(q).matches, () => false)
}
const usePhone = () => useMedia(PHONE_Q)
// wide screens: the layout sits around the scene's landmarks instead of a centred column
const useWide = () => useMedia('(min-width: 1100px)')

export default function Dashboard() {
  const router = useRouter()
  const theme = useTheme()
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [tasks, setTasks] = useState([])
  const [tags, setTags] = useState([])
  const [sessions, setSessions] = useState([])
  const [activity, setActivity] = useState({})
  const [tab, setTab] = useState('tasks')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('due')
  const [detailId, setDetailId] = useState(null)
  const [expanded, setExpanded] = useState(new Set())
  const [leaving, setLeaving] = useState(() => new Set())   // just-finished tasks stay on the board for a beat so the pearl pop can play
  const [doneOpen, setDoneOpen] = useState(false)
  const [showTags, setShowTags] = useState(false)
  const [showAccount, setShowAccount] = useState(false)
  const [events, setEvents] = useState([])
  const [calConnected, setCalConnected] = useState(false)
  const [focusTaskId, setFocusTaskId] = useState(null)
  const [today, setToday] = useState(todayStr())
  const [adding, setAdding] = useState(false)
  const [showPet, setShowPet] = useState(false)     // false | true | 'hatched'
  const [petPreview, setPetPreview] = useState(null)
  const [petData, setPetData] = useState(null)    // /api/pet: name, skin, owned, balances, all-time totals
  const [introStep, setIntroStep] = useState(null) // the Everfall tour: null = not running, else 0…7
  const introDone = useRef(false)
  const pending = useRef({})
  const pager = useRef(null)
  const deleted = useRef(new Set())
  const [toast, setToast] = useState(null)
  const alertBar = text => { setToast(text); setTimeout(() => setToast(null), 4000) }
  const phone = usePhone()
  const wide = useWide()

  // ── Boot ─────────────────────────────────────────────────────────────────────
  useEffect(() => {
    api('/api/auth/me').then(data => {
      const u = data?.user || data
      if (u?.id) { setUser(u); loadData() } else router.replace('/login')
    }).catch(() => router.replace('/login')).finally(() => setAuthLoading(false))
  }, []) // eslint-disable-line

  async function loadData() {
    // One batch. The intro must not decide "new account" off an empty task list that simply
    // has not come back yet, or a returning user gets the tour on every cold load.
    const [t, tg, f, a, pet] = await Promise.all([
      api('/api/tasks'), api('/api/tags'), api('/api/focus'), api('/api/activity'),
      api('/api/pet').catch(() => null),
    ])
    if (Array.isArray(t)) setTasks(t)
    if (Array.isArray(tg)) setTags(tg)
    if (Array.isArray(f)) setSessions(f)
    if (Array.isArray(a)) setActivity(Object.fromEntries(a.map(r => [r.date, r.count])))
    loadCalendar()
    if (pet && !pet.error) {
      setPetData(pet)
      try {
        const old = localStorage.getItem('db-pet-name')
        if (old && !pet.name) namePet(old)
        localStorage.removeItem('db-pet-name')
      } catch {}
    } else {
      // Pet fetch failed (e.g. table not yet created) — use a zero-state sentinel
      // so the intro can still detect a brand-new account rather than waiting forever.
      setPetData({ totalMinutes: 0, tasksDone: 0 })
    }
  }

  // ── Google Calendar ───────────────────────────────────────────
  const tzName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return 'America/New_York' } }
  async function loadCalendar() {
    const d = await api('/api/calendar/events').catch(() => null)
    if (d && d.connected) { setCalConnected(true); setEvents(Array.isArray(d.events) ? d.events : []) }
    else { setCalConnected(false); setEvents([]); if (d && d.needsReconnect) alertBar('Google Calendar needs reconnecting — reconnect it in Account.') }
  }
  async function syncCalendar() {
    const d = await api('/api/calendar/sync', { method: 'POST', body: { tz: tzName() } }).catch(() => null)
    if (d && d.needsReconnect) return alertBar('Google Calendar needs reconnecting — reconnect it in Account.')
    const t = await api('/api/tasks').catch(() => null)
    if (Array.isArray(t)) setTasks(t)
    await loadCalendar()
    const n = d ? (d.created || 0) + (d.updated || 0) : 0
    if (n) alertBar(`Synced ${n} task${n !== 1 ? 's' : ''} to Calendar.`)
    else if (d && d.connected) alertBar('Calendar up to date.')
  }
  async function createEvent(payload) {
    const d = await api('/api/calendar/events', { method: 'POST', body: { ...payload, tz: tzName() } }).catch(() => null)
    if (d && d.event) { setEvents(es => [...es, d.event]); return d.event }
    if (d && d.needsReconnect) alertBar('Google Calendar needs reconnecting — reconnect it in Account.')
    return null
  }
  async function updateEvent(id, patch) {
    const d = await api(`/api/calendar/event/${id}`, { method: 'PATCH', body: { ...patch, tz: tzName() } }).catch(() => null)
    if (d && d.event) setEvents(es => es.map(e => (e.id === id ? d.event : e)))
    return d && d.event
  }
  async function deleteEvent(id) {
    setEvents(es => es.filter(e => e.id !== id))
    await api(`/api/calendar/event/${id}`, { method: 'DELETE' }).catch(() => {})
  }
  async function convertEventToTask(eventId) {
    const d = await api('/api/calendar/to-task', { method: 'POST', body: { eventId } }).catch(() => null)
    if (d && d.task) {
      setTasks(ts => (ts.some(x => x.id === d.task.id) ? ts : [d.task, ...ts]))
      setEvents(es => es.map(e => (e.id === eventId ? { ...e, taskId: d.task.id } : e)))
      alertBar(d.existed ? 'Already a task.' : 'Added as a task.')
    }
  }
  // Feedback after returning from the Google consent screen
  useEffect(() => {
    const c = router.query.calendar
    if (!c) return
    const msgs = { connected: 'Google Calendar connected.', denied: 'Calendar connection cancelled.', failed: 'Calendar connection failed — try again.', norefresh: 'Allow calendar access to finish connecting.', badstate: 'Connection expired — try again.', config: 'Google is not configured on the server.' }
    if (msgs[c]) alertBar(msgs[c])
    if (c === 'connected') { setCalConnected(true); loadCalendar() }
    const { calendar, ...rest } = router.query
    router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true })
  }, [router.query.calendar]) // eslint-disable-line

  // Date rollover
  useEffect(() => {
    const check = () => { const d = todayStr(); if (d !== today) { setToday(d); loadData() } }
    const id = setInterval(check, 60000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check) }
  }, [today])

  useReminders(tasks)

  // N opens the new-task sheet (when not typing somewhere)
  useEffect(() => {
    const onKey = e => {
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey) return
      if (/input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable) return
      e.preventDefault(); setAdding(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ── Phone pager: the scroll position drives the scene and the hotbar ───────────
  useEffect(() => {
    if (!phone) { setScenePan(null); return }
    const el = pager.current
    if (el) el.scrollLeft = PAGES.indexOf(tab) * el.clientWidth
    setScenePan(PAGES.indexOf(tab))
    const keep = () => { const el = pager.current; if (el) { el.scrollLeft = PAGES.indexOf(tabRef.current) * el.clientWidth; setScenePan(PAGES.indexOf(tabRef.current)) } }
    window.addEventListener('resize', keep)
    return () => { window.removeEventListener('resize', keep); setScenePan(null) }
  }, [phone, authLoading]) // eslint-disable-line
  const tabRef = useRef(tab)
  tabRef.current = tab
  function onPagerScroll(e) {
    const el = e.currentTarget, p = el.scrollLeft / el.clientWidth
    setScenePan(p)
    const k = PAGES[Math.round(p)]
    if (k && k !== tabRef.current) { tabRef.current = k; setTab(k) }
  }
  function goTab(k) {
    if (!phone || !pager.current) return setTab(k)
    const el = pager.current
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollTo({ left: PAGES.indexOf(k) * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' })
  }

  // ── The pet: grows with focus time, mood from the last 3 days ─────────────────
  const pet = computePet({ sessions, tasks, totals: petData }, petPreview)
  const petName = petData?.name || ''
  const skin = petData?.skin || 'bluebird'
  async function refreshPet() {
    const d = await api('/api/pet').catch(() => null)
    if (d && !d.error) setPetData(d)
  }
  const petTimer = useRef(null)
  const refreshPetSoon = () => { clearTimeout(petTimer.current); petTimer.current = setTimeout(refreshPet, 1200) }
  useEffect(() => { setPetState({ stage: pet.stage.key, mood: pet.mood, skin }) }, [pet.stage.key, pet.mood, skin])
  // what you've bought for the scene; "calm" holds it all still (this device only)
  const [calm, setCalmState] = useState(false)
  useEffect(() => { try { setCalmState(localStorage.getItem('db-calm') === '1') } catch {} }, [])
  const setCalm = v => { setCalmState(v); try { localStorage.setItem('db-calm', v ? '1' : '0') } catch {} }
  const decorKey = (petData?.decor || []).join(',')
  useEffect(() => { setDecor({ owned: petData?.decor || [], calm }) }, [decorKey, calm])
  useEffect(() => { document.documentElement.dataset.trim = (petData?.decor || []).includes('gilt') ? 'gilt' : '' }, [decorKey])
  useEffect(() => {
    if (authLoading || !tasks.length || pet.real < 2) return
    try { if (!localStorage.getItem('db-pet-hatched')) { localStorage.setItem('db-pet-hatched', '1'); setShowPet('hatched') } } catch {}
  }, [pet.real, authLoading, tasks.length])
  // ── The Everfall intro ───────────────────────────────────────────────────────
  // Fires once when we know the user hasn't seen it (server flag). No task/session/pet
  // counting needed — the server is the source of truth, so deleting and recreating an
  // account always shows the intro on the new account regardless of localStorage state.
  useEffect(() => {
    if (authLoading || introDone.current || introStep !== null) return
    if (!user || user.introSeen) { introDone.current = true; return }
    introDone.current = true
    setIntroStep(0)
  }, [authLoading, user, introStep])
  // Panel 05's link row should already hold the quest from panel 04. Fill it if nothing is linked.
  useEffect(() => {
    if (introStep == null || PANELS[introStep]?.id !== 'clock') return
    setFocusTaskId(cur => {
      if (cur && tasks.some(t => t.id === cur && t.progress < 100)) return cur
      const open = tasks.find(t => t.progress < 100)
      return open ? open.id : cur
    })
  }, [introStep, tasks])
  function endIntro() {
    markIntroSeen() // localStorage fallback for replay detection
    api('/api/auth/intro-seen', { method: 'POST' }).catch(() => {}) // persist to server
    introDone.current = true
    setIntroStep(null); setShowPet(false); setPetPreview(null)
  }
  function replayIntro() { setShowPet(false); setPetPreview(null); setIntroStep(REPLAY_FROM) }

  async function namePet(n) {
    setPetData(d => d && { ...d, name: n })
    const d = await api('/api/pet', { method: 'PATCH', body: { name: n } })
    if (d && !d.error) setPetData(d)
  }
  async function buySkin(id) {
    const d = await api('/api/pet', { method: 'POST', body: { buy: id } })
    if (d && !d.error) { setPetData(d); petReact('focus') }
    return d
  }
  async function wearSkin(id) {
    setPetData(d => d && { ...d, skin: id })
    const d = await api('/api/pet', { method: 'PATCH', body: { skin: id } })
    if (d && !d.error) setPetData(d)
    return d
  }

  // ── Activity ─────────────────────────────────────────────────────────────────
  function recordActivity() {
    const d = todayStr()
    setActivity(a => ({ ...a, [d]: (a[d] || 0) + 1 }))
    api('/api/activity', { method: 'POST', body: { date: d } })
  }

  // ── Tasks ────────────────────────────────────────────────────────────────────
  // Optimistic local update + debounced PATCH (patches for one task are merged)
  function updateTask(id, patch, delay = 250) {
    if (deleted.current.has(id)) return
    setTasks(ts => ts.map(t => (t.id === id ? { ...t, ...patch } : t)))
    const p = (pending.current[id] ||= { patch: {}, timer: null })
    Object.assign(p.patch, patch)
    clearTimeout(p.timer)
    p.timer = setTimeout(async () => {
      const body = p.patch; delete pending.current[id]
      const data = await api(`/api/tasks/${id}`, { method: 'PATCH', body })
      if (data?.id) {
        setTasks(ts => ts.map(t => (t.id === id ? { ...t, completed_at: data.completed_at } : t)))
        if (data._next) setTasks(ts => [data._next, ...ts])
        const rw = data._reward   // the server decides whether a finished task counts (see lib/ledger.js)
        if (rw?.credit) {
          const label = rw.pearls > 0 ? `+${rw.pearls}` : `${rw.progress || TASKS_PER_PEARL}/${TASKS_PER_PEARL}`
          setTasks(ts => ts.map(t => (t.id === id ? { ...t, _pop: label } : t)))
          if (rw.pearls > 0) alertBar(rw.pearls > 1 ? `+${rw.pearls} bags of pearls` : '+1 bag of pearls')
        }
        if (rw) refreshPetSoon()
      }
    }, delay)
  }

  function setProgress(id, v) {
    const t = tasks.find(x => x.id === id); if (!t) return
    const td = todayStr()
    const history = [...(t.history || []).filter(h => h.date !== td), { date: td, progress: v }].slice(-14)
    updateTask(id, { progress: v, history })
    recordActivity()
    if (v === 100 && t.progress < 100) { petReact('task'); keepBriefly(id) }
    if ((v === 100) !== (t.progress === 100)) refreshPetSoon()
  }

  function keepBriefly(id) {
    setLeaving(s => new Set(s).add(id))
    setTimeout(() => setLeaving(s => { const n = new Set(s); n.delete(id); return n }), 1500)
  }

  async function addTask(q) {
    const name = q.name.trim(); if (!name) return
    const data = await api('/api/tasks', { method: 'POST', body: { name, due: q.due || null, due_time: q.time || null, tags: q.tag ? [q.tag] : [],
      repeat_type: q.repeatType || 'none', repeat_interval: q.repeatInterval || 1 } })
    if (data?.id) { setTasks(ts => [data, ...ts]); recordActivity() }
  }

  async function deleteTask(id) {
    // drop any edit still waiting to be saved, so it can't land after the delete
    const p = pending.current[id]; if (p) { clearTimeout(p.timer); delete pending.current[id] }
    const gone = tasks.find(t => t.id === id)
    deleted.current.add(id)
    setTasks(ts => ts.filter(t => t.id !== id))
    const r = await api(`/api/tasks/${id}`, { method: 'DELETE' }).catch(() => ({ error: 'offline' }))
    if (r?.error && gone) { deleted.current.delete(id); setTasks(ts => [gone, ...ts]); alertBar('Could not delete that task. Try again.') }
    else refreshPetSoon()
  }

  // ── Focus ────────────────────────────────────────────────────────────────────
  async function recordFocus(mins, completed, manual = false) {
    const task = focusTaskId ? tasks.find(t => t.id === focusTaskId) : null
    const body = { date: todayStr(), minutes: mins, completed, manual, task_name: task ? task.name : null,
      time_of_day: new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) }
    const data = await api('/api/focus', { method: 'POST', body })
    if (data?.id) {
      const { _reward: rw, ...session } = data
      setSessions(ss => [session, ...ss]); recordActivity()
      if (rw?.lilies) alertBar(`+${rw.lilies} water lily`)
      else if (completed && rw?.why === 'cap') alertBar('Daily lily limit reached. This session still counts in your stats.')
    }
    if (completed) petReact('focus')
    refreshPetSoon()
  }
  const timer = useTimer((m, c) => recordFocus(m, c))
  const manualLog = mins => { if (mins >= 1) recordFocus(mins, false, true) }
  async function deleteSession(id) {
    setSessions(ss => ss.filter(s => s.id !== id))
    await api('/api/focus', { method: 'DELETE', body: { id } })
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' })
    router.replace('/login')
  }

  function exportData() {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), tasks, tags, focus_sessions: sessions, activity }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `daily-brief-${todayStr()}.json`; a.click()
    URL.revokeObjectURL(a.href)
  }

  if (authLoading) return <div className="center-screen">Loading…</div>

  // ── Derived ──────────────────────────────────────────────────────────────────
  const live = tasks.filter(t => t.progress < 100)
  const nProg = live.filter(t => t.progress > 0).length
  const nDueToday = live.filter(t => t.due === today).length
  const nOverdue = live.filter(t => { const u = urgencyInfo(t.due); return u && u.diff < 0 }).length
  const overall = tasks.length ? Math.round(tasks.reduce((s, t) => s + t.progress, 0) / tasks.length) : 0
  const todayMins = sessions.filter(s => s.date === today).reduce((a, s) => a + s.minutes, 0)

  const filtered = tasks.filter(t => {
    if (filter === 'todo') return statusOf(t) === 'todo'
    if (filter === 'inprog') return statusOf(t) === 'inprog'
    if (filter === 'overdue') { const u = urgencyInfo(t.due); return u && u.diff < 0 && t.progress < 100 }
    if (filter === 'today') return t.due === today && t.progress < 100
    return true
  })
  const sortFn = (a, b) => {
    if (sort === 'due') { if (!a.due && !b.due) return 0; if (!a.due) return 1; if (!b.due) return -1; return a.due < b.due ? -1 : a.due > b.due ? 1 : 0 }
    if (sort === 'priority') return PRIORITY_SORT[a.priority || 'null'] - PRIORITY_SORT[b.priority || 'null']
    if (sort === 'progress') return b.progress - a.progress
    return (b.created_at || '').localeCompare(a.created_at || '')
  }
  const active = filtered.filter(t => t.progress < 100 || leaving.has(t.id)).sort(sortFn)
  const done = tasks.filter(t => t.progress === 100).sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || ''))

  // group into category stacks — ordered by the tag list (user's own order), then Unsorted
  const byCat = {}
  active.forEach(t => (byCat[categoryOf(t)] ||= []).push(t))
  const tagOrder = tags.map(g => g.name)
  const catNames = [...tagOrder, ...Object.keys(byCat).filter(n => !tagOrder.includes(n))]
  const shownCats = catNames.filter(n => byCat[n])
  const catColor = categoryColors(shownCats, tags)
  const groups = shownCats.map(n => ({ name: n, color: catColor[n], tasks: byCat[n] }))
  const toggleExpand = name => setExpanded(s => { const n = new Set(s); n.has(name) ? n.delete(name) : n.add(name); return n })
  const detailTask = detailId && tasks.find(t => t.id === detailId)

  const h = new Date().getHours()
  // greet by the part before any '@' so an email-style username still reads like a name
  const handle = (user?.username || '').split('@')[0]
  const name = handle ? handle[0].toUpperCase() + handle.slice(1) : ''
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

  const FILTERS = [['all', 'All', live.length], ['today', 'Due today', nDueToday], ['overdue', 'Overdue', nOverdue], ['inprog', 'In progress', nProg], ['todo', 'Not started', live.length - nProg]]
  const attention = nOverdue + nDueToday
  const HOTBAR = [
    ['tasks', 'Tasks', <PixelIcon name="quest" />, attention],
    ['focus', 'Focus', <PetPortrait stage={pet.stage.key} mood="content" skin={skin} scale={2} pose={timer.running ? 'Flap' : ''} className="hb-pet-mini" />],
    ['calendar', 'Calendar', <PixelIcon name="calendar" />],
    ['analytics', 'Stats', <PixelIcon name="stats" />],
  ]

  const hello = (
    <section className="hello">
      <div className="dateline">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
      <h1>{h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}{name && `, ${name}`}</h1>
      <p className="summary">
        {nDueToday ? <><b>{plural(nDueToday, 'task')}</b> due today</> : 'Nothing due today'}
        {nOverdue > 0 && <>, <b className="warn">{nOverdue} overdue</b></>}.{' '}
        <b>{nProg}</b> in progress, <b>{todayMins} min</b> focused, <b>{overall}%</b> through the list.
      </p>
    </section>
  )

  // wide: the first category gets the strip between the egg house and the falls, the rest go right of the falls
  const nLeft = groups.length > 1 ? Math.max(1, Math.round(groups.length / 3)) : 0
  const sparkId = (introStep != null && PANELS[introStep]?.id === 'quest' && tasks.length)
    ? tasks.filter(t => t.progress < 100).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0]?.id
    : null
  const stacks = gs => <CategoryStacks groups={gs} expanded={expanded} onToggleExpand={toggleExpand} onOpen={setDetailId} onProgress={setProgress} sparkId={sparkId} />
  const doneBlock = done.length > 0 && (
    <section className="done-section">
      <button className="done-toggle" aria-expanded={doneOpen} onClick={() => setDoneOpen(!doneOpen)}>
        <PixelIcon name={doneOpen ? 'up' : 'down'} size={10} /> Done <span className="filter-n">{done.length}</span>
      </button>
      {doneOpen && (
        <ul className="done-list">
          {done.map(t => (
            <li key={t.id}>
              <button className="card-check done" aria-label="Mark incomplete" onClick={() => setProgress(t.id, 0)} />
              <button className="done-name" onClick={() => setDetailId(t.id)}>{t.name}</button>
              <span className="done-when">{t.completed_at}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
  const boardHead = (
      <div className="board-head">
        <div className="board-title-row">
          <h2 className="board-title">Tasks</h2>
          {petData && <PearlMeter done={petData.taskCredits || 0} />}
        </div>
        <div className="chips">
          <label className="chip">
            <span className="sr-only">Show</span>
            <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter tasks">
              {FILTERS.map(([v, l, n]) => <option key={v} value={v}>{l} ({n})</option>)}
            </select>
          </label>
          <label className="chip">
            <span className="chip-k">Sort</span>
            <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort tasks">
              <option value="due">Due date</option><option value="priority">Priority</option>
              <option value="progress">Progress</option><option value="created">Newest</option>
            </select>
          </label>
        </div>
      </div>
  )
  const emptyNote = !groups.length && (
    <p className="empty">{filter === 'all' ? <>No open tasks. Press <kbd>N</kbd> or the <b>+</b> below to add one.</> : 'Nothing matches this filter.'}</p>
  )
  const tasksView = wide && !phone ? (
    <>
      <div className="zone-l">{stacks(groups.slice(0, nLeft))}{doneBlock}</div>
      <div className="zone-r">{boardHead}{emptyNote}{stacks(groups.slice(nLeft))}</div>
    </>
  ) : (
    <>
      {boardHead}
      {emptyNote}
      {stacks(groups)}
      {doneBlock}
    </>
  )
  const TITLES = { focus: 'Focus', calendar: 'Calendar', analytics: 'Stats' }
  const view = k => k === 'tasks' ? tasksView : (
    <section className={`tabview tab-${k}`} aria-label={TITLES[k]}>
      {phone && k !== 'calendar' && <h2 className="board-title page-title">{TITLES[k]}</h2>}
      {k === 'focus' && (
        <FocusTab timer={timer} tasks={tasks} sessions={sessions} focusTaskId={focusTaskId} setFocusTaskId={setFocusTaskId}
          onDeleteSession={deleteSession} onManualLog={manualLog} petStage={pet.stage.key} skin={skin} />
      )}
      {k === 'calendar' && <CalendarTab tasks={tasks} tags={tags} events={events} calConnected={calConnected}
        onCreateEvent={createEvent} onUpdateEvent={updateEvent} onDeleteEvent={deleteEvent}
        onConvertToTask={convertEventToTask} onSync={syncCalendar} />}
      {k === 'analytics' && <AnalyticsTab tasks={tasks} sessions={sessions} activity={activity} />}
    </section>
  )

  return (
    <div className={`shell${phone ? ' paged' : wide ? ' zoned' : ''}${introStep !== null ? ' intro-on' : ''}`}>
      {phone ? (
        // phones: the four pages sit side by side; swipe (or tap the hotbar) and the scene walks with you
        <div className="pager" ref={pager} onScroll={onPagerScroll}>
          {PAGES.map(k => (
            <div className="page" key={k} data-page={k} aria-hidden={tab !== k} inert={tab !== k ? '' : undefined}>
              {k === 'tasks' && hello}
              <main className="board">{view(k)}</main>
            </div>
          ))}
        </div>
      ) : (
        <>
          {hello}
          {wide && <button type="button" className={`pet-spot stage-${pet.stage.key}`} onClick={() => setShowPet(true)}
            aria-label={`${(pet.idx >= 2 && petName) || pet.stage.name}: open the pet panel`} title={(pet.idx >= 2 && petName) || pet.stage.name} />}
          {wide && tab !== 'focus' && <FocusHud timer={timer} todayMins={todayMins} onOpen={() => setTab('focus')} />}
          <main className="board">{view(tab)}</main>
        </>
      )}

      {/* tap the dog to hear the tour again; hidden while he is off the pan, and during the tour itself */}
      {introStep === null && <DogSpot onClick={replayIntro} />}

      {/* the hotbar: every control, always in the same place */}
      <nav className="hotbar" aria-label="Main">
        <button className={`hb-pet mood-${pet.mood}`} onClick={() => setShowPet(true)}
          aria-label={`${(pet.idx >= 2 && petName) || pet.stage.name}, ${MOODS[pet.mood].name.toLowerCase()}`} title={`${(pet.idx >= 2 && petName) || pet.stage.name} · ${MOODS[pet.mood].name}`}>
          <PetPortrait stage={pet.stage.key} mood={pet.mood} scale={2} skin={skin} />
          <span className="hb-mood" aria-hidden="true">{[0, 1, 2].map(i => <i key={i} className={i < { happy: 3, content: 2, sleepy: 1 }[pet.mood] ? 'on' : ''} />)}</span>
        </button>
        <button className="hb-add" onClick={() => setAdding(true)} aria-label="Add task (N)" title="Add task (N)">
          <PixelIcon name="plus" size={20} />
        </button>
        <div className="hb-group" role="tablist">
          {HOTBAR.map(([k, l, icon, badge]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`hb-btn${tab === k ? ' on' : ''}`} onClick={() => goTab(k)}>
              <span className="hb-icon">{icon}{badge > 0 && <span className="hb-badge" aria-label={`${badge} need attention`}>{badge}</span>}</span>
              <span className="hb-label">{k === 'focus' && timer.running && tab !== 'focus' ? mmss(timer.secs) : l}</span>
            </button>
          ))}
        </div>
        <div className="hb-group hb-small">
          <button className="hb-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'day' : 'night'}`} title={theme === 'dark' ? 'Day' : 'Night'}>
            <span className="hb-icon"><PixelIcon name={theme === 'dark' ? 'sun' : 'moon'} /></span><span className="hb-label">{theme === 'dark' ? 'Day' : 'Night'}</span>
          </button>
          <button className="hb-btn" onClick={() => setShowPet('shop')} title="Shop"><span className="hb-icon"><PixelIcon name="bag" /></span><span className="hb-label">Shop</span></button>
          <button className="hb-btn" onClick={() => setShowTags(true)} title="Tags"><span className="hb-icon"><PixelIcon name="tag" /></span><span className="hb-label">Tags</span></button>
          <button className="hb-btn" onClick={() => setShowAccount(true)} title="Account"><span className="hb-icon"><PixelIcon name="person" /></span><span className="hb-label">Me</span></button>
        </div>
      </nav>

      {toast && <div className="toast" role="status">{toast}</div>}
      {adding && <AddTaskSheet tags={tags} onAdd={addTask} onClose={() => setAdding(false)} />}
      {detailTask && <TaskDetail key={detailTask.id} task={detailTask} tags={tags} onClose={() => setDetailId(null)}
        onProgress={setProgress} onUpdate={updateTask} onDelete={deleteTask} />}
      {showAccount && <AccountModal user={user} onSaved={u => setUser(x => ({ ...x, ...u }))} onClose={() => setShowAccount(false)}
        onExport={exportData} onSignOut={logout}
        onReplayIntro={() => { setShowAccount(false); replayIntro() }}
        calendarConnected={calConnected} onCalendarChange={v => { setCalConnected(v); if (!v) setEvents([]) }} />}
      {showPet && <PetPanel key={String(showPet)} pet={pet} petData={petData} name={petName} skin={skin} onName={namePet} onBuy={buySkin} onWear={wearSkin}
        hatched={showPet === 'hatched'} initialTab={showPet === 'shop' ? 'shop' : showPet === 'stages' ? 'stages' : 'bird'}
        preview={petPreview} onPreview={setPetPreview} calm={calm} onCalm={setCalm} onClose={() => setShowPet(false)} />}
      {showTags && <TagModal tags={tags} setTags={updater => {
        // Intercept tag updates: when a tag is renamed, also update task tag name strings
        setTags(prev => {
          const next = typeof updater === 'function' ? updater(prev) : updater
          const renamed = {}
          prev.forEach(old => {
            const updated = next.find(n => n.id === old.id)
            if (updated && updated.name !== old.name) renamed[old.name] = updated.name
          })
          if (Object.keys(renamed).length > 0) {
            setTasks(ts => ts.map(t => ({ ...t, tags: (t.tags || []).map(tag => renamed[tag] ?? tag) })))
          }
          return next
        })
      }} onClose={() => setShowTags(false)} />}

      {introStep !== null && (
        <EverfallIntro step={introStep} onStep={setIntroStep} onEnd={endIntro}
          tasks={tasks} timerRunning={timer.running} phone={phone} dark={theme === 'dark'}
          onTab={k => (phone ? goTab(k) : setTab(k))} onSheet={setShowPet} onPreview={setPetPreview}
          onGateMet={g => { if (g === 'task') setAdding(false) }} />
      )}
    </div>
  )
}
