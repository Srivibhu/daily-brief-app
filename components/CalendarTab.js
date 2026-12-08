import { useState } from 'react'
import { todayStr, statusOf, urgencyInfo } from '../lib/util'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const pad = n => String(n).padStart(2, '0')

export default function CalendarTab({ tasks, tags, events = [], calConnected = false,
  onCreateEvent, onUpdateEvent, onDeleteEvent, onConvertToTask, onSync }) {
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [sel, setSel] = useState(now.getDate())
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState({ title: '', time: '' })
  const [editId, setEditId] = useState(null)
  const [editDraft, setEditDraft] = useState({ title: '', time: '' })
  const [confirmDel, setConfirmDel] = useState(null)
  const [syncing, setSyncing] = useState(false)

  const move = dir => {
    let m = month + dir, y = year
    if (m > 11) { m = 0; y++ } if (m < 0) { m = 11; y-- }
    setMonth(m); setYear(y); setSel(null); setAdding(false); setEditId(null)
  }
  const first = new Date(year, month, 1).getDay(), dim = new Date(year, month + 1, 0).getDate(), today = todayStr()

  // Bucket tasks and events by day-of-month for this view
  const tByDay = {}, eByDay = {}
  tasks.forEach(t => { if (t.due && +t.due.slice(0, 4) === year && +t.due.slice(5, 7) - 1 === month) (tByDay[+t.due.slice(8, 10)] ||= []).push(t) })
  events.forEach(e => { if (e.date && +e.date.slice(0, 4) === year && +e.date.slice(5, 7) - 1 === month) (eByDay[+e.date.slice(8, 10)] ||= []).push(e) })

  const selDateStr = sel ? `${year}-${pad(month + 1)}-${pad(sel)}` : null
  const selTasks = sel ? tByDay[sel] || [] : []
  const selEvents = (sel ? eByDay[sel] || [] : []).slice().sort((a, b) => (a.time || '').localeCompare(b.time || ''))
  const chip = n => { const g = tags.find(x => x.name === n); return g && <span key={n} className="tag" style={{ background: g.color + '33', color: 'var(--text)', boxShadow: `inset 0 0 0 1px ${g.color}` }}>{g.name}</span> }

  async function addEvent(e) {
    e.preventDefault()
    if (!draft.title.trim() || !selDateStr) return
    await onCreateEvent?.({ title: draft.title.trim(), date: selDateStr, time: draft.time || null })
    setDraft({ title: '', time: '' }); setAdding(false)
  }
  function startEdit(ev) { setEditId(ev.id); setEditDraft({ title: ev.title, time: ev.time || '' }) }
  async function saveEdit(ev) {
    await onUpdateEvent?.(ev.id, { title: editDraft.title.trim() || ev.title, date: ev.date, time: editDraft.time || null })
    setEditId(null)
  }
  async function doSync() { setSyncing(true); await onSync?.(); setSyncing(false) }

  return (
    <div className="cal-view">
      <div className="cal-main">
        <div className="cal-header">
          <span className="cal-title">{MONTHS[month]} {year}</span>
          <button className="cal-nav" onClick={() => move(-1)} aria-label="Previous month">‹</button>
          <button className="cal-nav" onClick={() => move(1)} aria-label="Next month">›</button>
        </div>

        {calConnected && (
          <div className="cal-toolbar">
            <span className="cal-legend"><span className="cal-dot" style={{ background: 'var(--blue)' }} /> task <span className="cal-ev-dot" /> event</span>
            <button type="button" className="link-btn" disabled={syncing} onClick={doSync} title="Push your tasks with due dates to Google Calendar">
              {syncing ? 'Syncing…' : '↻ Sync tasks'}
            </button>
          </div>
        )}

        <div className="cal-grid">
          {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => <div key={d} className="cal-dow">{d}</div>)}
          {Array.from({ length: first }, (_, i) => <div key={'e' + i} className="cal-cell empty" />)}
          {Array.from({ length: dim }, (_, i) => {
            const day = i + 1, ds = `${year}-${pad(month + 1)}-${pad(day)}`
            const ts = tByDay[day] || [], evs = eByDay[day] || []
            const n = ts.length + evs.length
            return (
              <button type="button" key={day} aria-pressed={sel === day}
                aria-label={`${MONTHS[month]} ${day}${n ? `, ${ts.length} due, ${evs.length} events` : ''}`}
                className={`cal-cell${ds === today ? ' today' : ''}${sel === day ? ' selected' : ''}`}
                onClick={() => { setSel(sel === day ? null : day); setAdding(false); setEditId(null) }}>
                <span className="cal-day">{day}</span>
                <span className="cal-dots">
                  {ts.slice(0, 4).map(t => <span key={t.id} className="cal-dot" style={{ background: (urgencyInfo(t.due) || {}).color || 'var(--blue)' }} />)}
                  {evs.slice(0, 4).map(ev => <span key={ev.id} className="cal-ev-dot" />)}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {sel && (
        <section className="panel cal-selected-tasks">
          <div className="cal-selected-date">
            {new Date(year, month, sel).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          </div>

          {/* Events */}
          {calConnected && selEvents.map(ev => (
            <div className="cal-event-row" key={ev.id}>
              {editId === ev.id ? (
                <div className="cal-event-edit">
                  <input className="field-input" value={editDraft.title} aria-label="Event title"
                    onChange={e => setEditDraft({ ...editDraft, title: e.target.value })} />
                  <input className="field-input" type="time" value={editDraft.time} aria-label="Event time"
                    onChange={e => setEditDraft({ ...editDraft, time: e.target.value })} />
                  <button className="link-btn" onClick={() => saveEdit(ev)}>Save</button>
                  <button className="link-btn" onClick={() => setEditId(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <span className="cal-ev-dot" />
                  <span className="cal-ev-time">{ev.allDay ? 'All day' : (ev.time || '')}</span>
                  <span className="cal-task-name">{ev.title}</span>
                  <span className="cal-ev-actions">
                    {!ev.taskId && <button className="link-btn" title="Add as a task" onClick={() => onConvertToTask?.(ev.id)}>+ task</button>}
                    {ev.taskId && <span className="cal-ev-tasktag">task</span>}
                    <button className="link-btn" title="Edit" onClick={() => startEdit(ev)}>Edit</button>
                    {confirmDel === ev.id
                      ? <button className="link-btn danger" onClick={() => { onDeleteEvent?.(ev.id); setConfirmDel(null) }}>Delete?</button>
                      : <button className="link-btn danger" title="Delete" onClick={() => setConfirmDel(ev.id)}>×</button>}
                  </span>
                </>
              )}
            </div>
          ))}

          {/* Tasks */}
          {selTasks.map(t => {
            const u = urgencyInfo(t.due), s = statusOf(t)
            return (
              <div className="cal-task-row" key={t.id}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, display: 'inline-block', background: s === 'done' ? 'var(--green)' : s === 'inprog' ? 'var(--amber)' : 'var(--dim)' }} />
                <span className="cal-task-name">{t.name}</span>
                {t.google_event_id && <span className="cal-ev-tasktag" title="On your calendar">cal</span>}
                {u && <span style={{ fontFamily: 'var(--sans)', fontSize: 10, fontWeight: 700, color: u.color }}>{u.label}</span>}
                {(t.tags || []).map(chip)}
              </div>
            )
          })}

          {!selTasks.length && !selEvents.length && <div className="empty" style={{ padding: '7px 0', fontSize: 12 }}>Nothing on this day</div>}

          {/* Add event */}
          {calConnected ? (
            adding ? (
              <form className="cal-add-event" onSubmit={addEvent}>
                <input className="field-input" autoFocus placeholder="New event…" value={draft.title}
                  onChange={e => setDraft({ ...draft, title: e.target.value })} />
                <input className="field-input" type="time" aria-label="Time (optional)" value={draft.time}
                  onChange={e => setDraft({ ...draft, time: e.target.value })} />
                <button type="submit" className="link-btn" disabled={!draft.title.trim()}>Add</button>
                <button type="button" className="link-btn" onClick={() => { setAdding(false); setDraft({ title: '', time: '' }) }}>Cancel</button>
              </form>
            ) : (
              <button type="button" className="link-btn cal-add-toggle" onClick={() => setAdding(true)}>+ Add event</button>
            )
          ) : (
            <div className="cal-connect-hint">
              <small>Connect Google Calendar to see your events here and push tasks to it.</small>
              <a className="link-btn" href="/api/calendar/connect">Connect Google Calendar →</a>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
