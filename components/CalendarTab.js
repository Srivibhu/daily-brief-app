import { useState } from 'react'
import { todayStr, statusOf, urgencyInfo } from '../lib/util'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const pad = n => String(n).padStart(2, '0')
const ds = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`

export default function CalendarTab({ tasks, tags, events = [], calConnected = false,
  onCreateEvent, onUpdateEvent, onDeleteEvent, onConvertToTask, onSync }) {
  const now = new Date()
  const [view, setView] = useState(() => { try { return localStorage.getItem('db-cal-view') || 'month' } catch { return 'month' } })
  const [cur, setCur] = useState({ y: now.getFullYear(), m: now.getMonth(), d: now.getDate() })
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ title: '', time: '' })
  const [editId, setEditId] = useState(null)
  const [editDraft, setEditDraft] = useState({ title: '', time: '' })
  const [confirmDel, setConfirmDel] = useState(null)
  const [syncing, setSyncing] = useState(false)

  const pick = v => { setView(v); setEditId(null); setAdding(false); try { localStorage.setItem('db-cal-view', v) } catch {} }
  const curDate = new Date(cur.y, cur.m, cur.d)
  const today = todayStr()

  // Bucket everything by full date string
  const evBy = {}, tBy = {}
  events.forEach(e => { if (e.date) (evBy[e.date] ||= []).push(e) })
  tasks.forEach(t => { if (t.due) (tBy[t.due] ||= []).push(t) })
  const dayItems = key => ({
    events: (evBy[key] || []).slice().sort((a, b) => (a.allDay === b.allDay ? (a.time || '').localeCompare(b.time || '') : a.allDay ? -1 : 1)),
    tasks: tBy[key] || [],
  })

  const step = dir => {
    const d = new Date(cur.y, cur.m, cur.d)
    if (view === 'month') d.setMonth(d.getMonth() + dir)
    else if (view === 'week') d.setDate(d.getDate() + 7 * dir)
    else d.setDate(d.getDate() + dir)
    setCur({ y: d.getFullYear(), m: d.getMonth(), d: d.getDate() }); setAdding(false); setEditId(null)
  }
  const goToday = () => setCur({ y: now.getFullYear(), m: now.getMonth(), d: now.getDate() })

  const weekDays = () => {
    const start = new Date(cur.y, cur.m, cur.d); start.setDate(start.getDate() - start.getDay())
    return Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d })
  }
  const title = view === 'month' ? `${MONTHS[cur.m]} ${cur.y}`
    : view === 'day' ? curDate.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
      : (() => { const w = weekDays(); const a = w[0], b = w[6]; return `${MON[a.getMonth()]} ${a.getDate()} – ${a.getMonth() === b.getMonth() ? b.getDate() : MON[b.getMonth()] + ' ' + b.getDate()}` })()

  const chip = n => { const g = tags.find(x => x.name === n); return g && <span key={n} className="tag" style={{ background: g.color + '33', color: 'var(--text)', boxShadow: `inset 0 0 0 1px ${g.color}` }}>{g.name}</span> }

  // ── Actions ──
  async function addEvent(e, key) {
    e.preventDefault()
    if (!draft.title.trim()) return
    await onCreateEvent?.({ title: draft.title.trim(), date: key, time: draft.time || null })
    setDraft({ title: '', time: '' }); setAdding(false)
  }
  function startEdit(ev) { setEditId(ev.id); setEditDraft({ title: ev.title, time: ev.time || '' }); setConfirmDel(null) }
  async function saveEdit(ev) {
    await onUpdateEvent?.(ev.id, { title: editDraft.title.trim() || ev.title, date: ev.date, time: editDraft.time || null })
    setEditId(null)
  }
  async function doSync() { setSyncing(true); await onSync?.(); setSyncing(false) }

  // ── Shared rows ──
  function EventRow({ ev }) {
    if (editId === ev.id) return (
      <div className="cal-item editing">
        <input className="field-input" autoFocus value={editDraft.title} aria-label="Event title"
          onChange={e => setEditDraft({ ...editDraft, title: e.target.value })} />
        <input className="field-input cal-item-timeinput" type="time" value={editDraft.time} aria-label="Event time"
          onChange={e => setEditDraft({ ...editDraft, time: e.target.value })} />
        <button className="link-btn" onClick={() => saveEdit(ev)}>Save</button>
        <button className="link-btn" onClick={() => setEditId(null)}>Cancel</button>
      </div>
    )
    return (
      <div className="cal-item">
        <span className="cal-item-marker ev" />
        <span className="cal-item-time">{ev.allDay ? 'all-day' : (ev.time || '')}</span>
        <span className="cal-item-title">{ev.title}</span>
        <span className="cal-item-actions">
          {ev.taskId ? <span className="cal-badge">task</span>
            : <button className="cal-act" title="Add as task" onClick={() => onConvertToTask?.(ev.id)}>+task</button>}
          <button className="cal-act" title="Edit" onClick={() => startEdit(ev)}>edit</button>
          {confirmDel === ev.id
            ? <button className="cal-act danger" onClick={() => { onDeleteEvent?.(ev.id); setConfirmDel(null) }}>delete?</button>
            : <button className="cal-act danger" title="Delete" onClick={() => setConfirmDel(ev.id)}>×</button>}
        </span>
      </div>
    )
  }
  function TaskRow({ t }) {
    const u = urgencyInfo(t.due), s = statusOf(t)
    return (
      <div className="cal-item">
        <span className={`cal-item-marker task ${s}`} />
        <span className="cal-item-time" />
        <span className="cal-item-title">{t.name}</span>
        <span className="cal-item-meta">
          {t.google_event_id && <span className="cal-badge cal-badge-soft" title="On your calendar">cal</span>}
          {u && <span className="cal-urg" style={{ color: u.color }}>{u.label}</span>}
          {(t.tags || []).map(chip)}
        </span>
      </div>
    )
  }

  // Agenda for one day (used by Month's side panel and Day view)
  function Agenda({ dateKey, roomy }) {
    const { events: evs, tasks: ts } = dayItems(dateKey)
    return (
      <div className={`cal-agenda${roomy ? ' roomy' : ''}`}>
        {!evs.length && !ts.length && <div className="empty cal-empty">Nothing on this day</div>}
        {!!evs.length && <div className="cal-group">Events</div>}
        {evs.map(ev => <EventRow key={ev.id} ev={ev} />)}
        {!!ts.length && <div className="cal-group">Tasks due</div>}
        {ts.map(t => <TaskRow key={t.id} t={t} />)}

        {calConnected ? (
          adding ? (
            <form className="cal-add" onSubmit={e => addEvent(e, dateKey)}>
              <input className="field-input" autoFocus placeholder="New event…" value={draft.title}
                onChange={e => setDraft({ ...draft, title: e.target.value })} />
              <input className="field-input cal-item-timeinput" type="time" aria-label="Time" value={draft.time}
                onChange={e => setDraft({ ...draft, time: e.target.value })} />
              <button type="submit" className="link-btn" disabled={!draft.title.trim()}>Add</button>
              <button type="button" className="link-btn" onClick={() => { setAdding(false); setDraft({ title: '', time: '' }) }}>Cancel</button>
            </form>
          ) : <button type="button" className="link-btn cal-add-toggle" onClick={() => setAdding(true)}>+ Add event</button>
        ) : (
          <div className="cal-connect-hint">
            <small>Connect Google Calendar to see events and push tasks to it.</small>
            <a className="link-btn" href="/api/calendar/connect">Connect Google Calendar →</a>
          </div>
        )}
      </div>
    )
  }

  // ── Header ──
  const header = (
    <div className="cal-head">
      <div className="cal-head-nav">
        <button className="cal-nav" onClick={() => step(-1)} aria-label="Previous">‹</button>
        <span className="cal-title">{title}</span>
        <button className="cal-nav" onClick={() => step(1)} aria-label="Next">›</button>
        <button className="cal-today-btn" onClick={goToday}>Today</button>
      </div>
      <div className="cal-head-right">
        <div className="cal-seg" role="tablist" aria-label="Calendar view">
          {['day', 'week', 'month'].map(v => (
            <button key={v} role="tab" aria-selected={view === v} className={`cal-seg-btn${view === v ? ' on' : ''}`} onClick={() => pick(v)}>
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        {calConnected && <button className="link-btn cal-sync" disabled={syncing} onClick={doSync} title="Push tasks with due dates to Google Calendar">{syncing ? 'Syncing…' : '↻ Sync tasks'}</button>}
      </div>
    </div>
  )

  // ── Month ──
  function MonthView() {
    const first = new Date(cur.y, cur.m, 1).getDay(), dim = new Date(cur.y, cur.m + 1, 0).getDate()
    const selKey = ds(cur.y, cur.m, cur.d)
    return (
      <div className="cal-month">
        <div className="cal-grid">
          {DOW.map(d => <div key={d} className="cal-dow">{d}</div>)}
          {Array.from({ length: first }, (_, i) => <div key={'e' + i} className="cal-cell empty" />)}
          {Array.from({ length: dim }, (_, i) => {
            const day = i + 1, key = ds(cur.y, cur.m, day)
            const ts = tBy[key] || [], evs = evBy[key] || []
            return (
              <button type="button" key={day} aria-pressed={cur.d === day}
                className={`cal-cell${key === today ? ' today' : ''}${cur.d === day ? ' selected' : ''}`}
                onClick={() => { setCur({ ...cur, d: day }); setAdding(false); setEditId(null) }}
                onDoubleClick={() => { setCur({ ...cur, d: day }); pick('day') }}>
                <span className="cal-day">{day}</span>
                <span className="cal-dots">
                  {ts.slice(0, 4).map(t => <span key={t.id} className="cal-dot" style={{ background: (urgencyInfo(t.due) || {}).color || 'var(--blue)' }} />)}
                  {evs.slice(0, 4).map(ev => <span key={ev.id} className="cal-ev-dot" />)}
                </span>
              </button>
            )
          })}
        </div>
        <section className="panel cal-side">
          <div className="cal-side-head">
            <span className="cal-selected-date">{new Date(cur.y, cur.m, cur.d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
            <button className="link-btn" onClick={() => pick('day')}>Open day →</button>
          </div>
          <Agenda dateKey={selKey} />
        </section>
      </div>
    )
  }

  // ── Week ──
  function WeekView() {
    const days = weekDays()
    return (
      <div className="cal-week">
        {days.map(d => {
          const key = ds(d.getFullYear(), d.getMonth(), d.getDate())
          const { events: evs, tasks: ts } = dayItems(key)
          return (
            <div className={`cal-weekcol${key === today ? ' today' : ''}`} key={key}>
              <button className="cal-weekhead" onClick={() => { setCur({ y: d.getFullYear(), m: d.getMonth(), d: d.getDate() }); pick('day') }}>
                <span className="cal-weekdow">{DOW[d.getDay()]}</span>
                <span className="cal-weeknum">{d.getDate()}</span>
              </button>
              <div className="cal-weekbody">
                {!evs.length && !ts.length && <div className="cal-week-empty">—</div>}
                {evs.map(ev => (
                  <div className="cal-mini ev" key={ev.id} title={ev.title}>
                    <span className="cal-item-marker ev" />
                    {!ev.allDay && ev.time && <span className="cal-mini-time">{ev.time}</span>}
                    <span className="cal-mini-title">{ev.title}</span>
                  </div>
                ))}
                {ts.map(t => (
                  <div className="cal-mini task" key={t.id} title={t.name}>
                    <span className={`cal-item-marker task ${statusOf(t)}`} />
                    <span className="cal-mini-title">{t.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  // ── Day ──
  function DayView() {
    const key = ds(cur.y, cur.m, cur.d)
    return (
      <section className="panel cal-day-panel">
        <Agenda dateKey={key} roomy />
      </section>
    )
  }

  return (
    <div className="cal-shell">
      {header}
      {view === 'month' && <MonthView />}
      {view === 'week' && <WeekView />}
      {view === 'day' && <DayView />}
    </div>
  )
}
