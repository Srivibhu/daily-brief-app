import { useState } from 'react'
import { WeekBars } from './charts'
import PetTimer from './PetTimer'
import { todayStr, dateStr } from '../lib/util'

const LABEL = { focus: 'Focus', short: 'Short Break', long: 'Long Break' }
const SHORT_LABEL = { focus: 'Focus', short: 'Short', long: 'Long' }
const MAXES = { focus: 120, short: 60, long: 120 }
const GOAL = 100

export function weekData(sessions) {
  const labels = [], data = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i)
    const k = dateStr(d)
    labels.push(d.toLocaleDateString(undefined, { weekday: 'short' }))
    data.push(sessions.filter(s => s.date === k).reduce((a, s) => a + s.minutes, 0))
  }
  return { labels, data }
}

// One row in the "Edit times" panel: − [number] + for a single mode
function DurationRow({ m, timer }) {
  const mins = timer.durations[m]
  const max = MAXES[m]
  const set = v => {
    const n = Math.max(1, Math.min(max, v))
    timer.setDurations({ ...timer.durations, [m]: n })
  }
  return (
    <div className="dur-row">
      <span className="dur-name">{SHORT_LABEL[m]}</span>
      <div className="dur-stepper">
        <button type="button" className="dur-btn" aria-label={`Decrease ${SHORT_LABEL[m]}`}
          disabled={timer.running || mins <= 1} onClick={() => set(mins - 1)}>−</button>
        <input className="dur-input" type="number" min="1" max={max} value={mins}
          disabled={timer.running} aria-label={`${SHORT_LABEL[m]} minutes`}
          onChange={e => set(parseInt(e.target.value) || 1)} />
        <button type="button" className="dur-btn" aria-label={`Increase ${SHORT_LABEL[m]}`}
          disabled={timer.running || mins >= max} onClick={() => set(mins + 1)}>+</button>
      </div>
      <span className="dur-unit">min</span>
    </div>
  )
}

export default function FocusTab({ timer, tasks, sessions, focusTaskId, setFocusTaskId, onDeleteSession, onManualLog, petStage = 'egg', skin = 'bluebird' }) {
  const [manual, setManual] = useState('')
  const [editing, setEditing] = useState(false)
  const today = sessions.filter(s => s.date === todayStr())
  const mins = today.reduce((a, s) => a + s.minutes, 0)
  const full = today.filter(s => s.completed).length
  const { labels, data } = weekData(sessions)
  const dots = timer.count % 4 || (timer.count > 0 ? 4 : 0)

  return (
    <div className="focus-layout">
      <div className="timer-panel">
        <div className="timer-modes">
          {['focus', 'short', 'long'].map(m => (
            <button key={m} className={`tmode${timer.mode === m ? ' active' : ''}`} onClick={() => timer.setMode(m)}>
              {SHORT_LABEL[m]}<span className="tmode-mins">{timer.durations[m]}m</span>
            </button>
          ))}
          <button className={`tmode tmode-edit-toggle${editing ? ' active' : ''}`}
            onClick={() => setEditing(e => !e)} title="Change timer lengths" aria-label="Edit timer lengths" aria-pressed={editing}>
            ⚙
          </button>
        </div>

        {editing && (
          <div className="dur-editor" role="group" aria-label="Timer lengths">
            {['focus', 'short', 'long'].map(m => <DurationRow key={m} m={m} timer={timer} />)}
            <div className="dur-hint">{timer.running ? 'Pause the timer to change lengths' : 'Saved for next time'}</div>
          </div>
        )}

        <div className={`timer-stage${timer.running ? ' running' : ''}`}>
          <PetTimer stage={petStage} skin={skin} mode={timer.mode} running={timer.running} secs={timer.secs} total={timer.total} count={timer.count} />
          <div className="timer-display">{String(Math.floor(timer.secs / 60)).padStart(2, '0')}:{String(timer.secs % 60).padStart(2, '0')}</div>
          <div className="timer-mode-label">{LABEL[timer.mode]}</div>
          <div className="timer-session-dots">
            {[0, 1, 2, 3].map(i => <div key={i} className={`session-dot${i < dots ? ' done' : ''}`} />)}
          </div>
        </div>
        <div className="timer-controls">
          <button className="tbtn" onClick={timer.reset} title="Reset" aria-label="Reset">↺</button>
          <button className={`tbtn primary${timer.running ? ' running' : ''}`} onClick={timer.toggle}>
            {timer.running ? 'Pause' : timer.secs < timer.total ? 'Resume' : 'Start'}
          </button>
          <button className="tbtn" onClick={timer.skip} title="Skip" aria-label="Skip">⏭</button>
        </div>
        <label className="task-link-row chip">
          <select value={focusTaskId || ''} onChange={e => setFocusTaskId(e.target.value || null)}>
            <option value="">Link to a task…</option>
            {tasks.filter(t => t.progress < 100).map(t => <option key={t.id} value={t.id}>{t.name.slice(0, 40)}</option>)}
          </select>
        </label>
      </div>

      <div className="panel-col">
        <section className="panel">
          <div className="panel-label">Today's focus</div>
          <div className="today-focus">
            <div className="focus-steps"><div className="big-mins">{mins}</div><div className="unit">min</div></div>
            <div className="focus-bar-track"><div className="focus-bar-fill" style={{ width: Math.min(100, Math.round(mins / GOAL * 100)) + '%' }} /></div>
            <div className="focus-subtext">{full} session{full !== 1 ? 's' : ''} done · goal {GOAL} min a day</div>
          </div>
        </section>
        <section className="panel">
          <div className="panel-label">This week</div>
          <div className="week-chart-wrap"><WeekBars labels={labels} data={data} /></div>
        </section>
        <section className="panel">
          <div className="panel-label">Today's sessions</div>
          <div className="session-log">
            {!today.length && <div className="empty" style={{ padding: '8px 0', fontSize: 13 }}>No sessions yet. Start the timer!</div>}
            {[...today].reverse().map(s => (
              <div className="slog-item" key={s.id}>
                <div className="slog-dot" style={s.completed ? undefined : { background: 'var(--dim)' }} />
                <div className="slog-text">
                  {s.task_name && <><span style={{ color: 'var(--text)' }}>{s.task_name}</span> · </>}
                  {s.manual ? 'Manual entry' : s.completed ? 'Full session' : 'Partial'}
                </div>
                <div className="slog-dur">{s.time_of_day ? s.time_of_day + ' · ' : ''}{s.minutes}m</div>
                <button className="slog-del" title="Remove" onClick={() => onDeleteSession(s.id)}>×</button>
              </div>
            ))}
          </div>
          <div className="manual-log-row">
            <input type="number" className="due-input" min="1" placeholder="Minutes" value={manual}
              onChange={e => setManual(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { onManualLog(+manual); setManual('') } }} />
            <button className="link-btn" onClick={() => { onManualLog(+manual); setManual('') }}>+ Log minutes</button>
          </div>
        </section>
      </div>
    </div>
  )
}
