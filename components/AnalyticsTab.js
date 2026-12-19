import { fmtMins, isoWeekYear, dateStr } from '../lib/util'

function weeklyStats(tasks) {
  const weeks = {}
  const bump = (d, field) => {
    const { week, year } = isoWeekYear(new Date(d + 'T00:00:00'))
    const key = `${year}-W${String(week).padStart(2, '0')}`
    const w = (weeks[key] ||= { key, week, year, scheduled: 0, completed: 0 })
    w[field]++
  }
  tasks.forEach(t => { if (t.created_at) bump(t.created_at, 'scheduled'); if (t.progress === 100 && t.completed_at) bump(t.completed_at, 'completed') })
  return Object.values(weeks).sort((a, b) => b.key.localeCompare(a.key)).slice(0, 8)
}

export default function AnalyticsTab({ tasks, sessions, activity = {} }) {
  const now = new Date()
  const cells = Array.from({ length: 28 }, (_, i) => {
    const d = new Date(now); d.setDate(d.getDate() - (27 - i))
    const k = dateStr(d), c = activity[k] || 0
    return { k, c, l: c === 0 ? 0 : c <= 2 ? 1 : c <= 5 ? 2 : 3 }
  })
  const weeks = weeklyStats(tasks)
  const cur = isoWeekYear(new Date()), lastD = new Date(); lastD.setDate(lastD.getDate() - 7)
  const last = isoWeekYear(lastD)
  const find = w => weeks.find(x => x.week === w.week && x.year === w.year) || { scheduled: 0, completed: 0 }
  const tw = find(cur), lw = find(last)
  const pct = lw.completed === 0 ? null : Math.round(((tw.completed - lw.completed) / lw.completed) * 100)
  const max = Math.max(...weeks.map(w => Math.max(w.scheduled, w.completed)), 1)
  const total = sessions.reduce((a, s) => a + s.minutes, 0)
  const days = new Set(sessions.map(s => s.date)).size
  const recent = tasks.filter(t => t.progress === 100).sort((a, b) => (b.completed_at || '').localeCompare(a.completed_at || '')).slice(0, 10)

  // "Added" counts tasks created this week; "Completed" counts tasks finished
  // this week (which may have been added earlier), so the two can differ.
  const stats = [
    ['Added this week', tw.scheduled], ['Completed this week', tw.completed, 'var(--green)'],
    ['Completion rate', tw.scheduled ? Math.round(tw.completed / tw.scheduled * 100) + '%' : '—'],
    ['Completed vs last week', pct === null ? '—' : `${pct > 0 ? '+' : ''}${pct}%`, pct === null ? undefined : pct >= 0 ? 'var(--green)' : 'var(--red)'],
    ['Total focus (90d)', fmtMins(total), 'var(--green)'], ['Focus days', days], ['Avg focus / day', days ? fmtMins(Math.round(total / days)) : '—'], ['All tasks', tasks.length],
  ]
  return (
    <div className="stats-view">
      <dl className="figures">
        {stats.map(([l, v, c]) => <div className="figure" key={l}><dd style={{ color: c || 'var(--text)' }}>{v}</dd><dt>{l}</dt></div>)}
      </dl>
      <div className="stats-main">
      <div className="art-label">Last 4 weeks · {cells.filter(c => c.c > 0).length} active days</div>
      <div className="activity-grid wide">{cells.map(c => <div key={c.k} className={`act-cell act-${c.l}`} title={`${c.k}: ${c.c}`} />)}</div>
      <section className="panel">
      <div className="panel-label">Tasks by week <span className="legend"><i style={{ background: 'var(--wood)' }} />added <i style={{ background: 'var(--leaf)' }} />completed</span></div>
      {!weeks.length && <div className="empty">No task history yet</div>}
      {weeks.length > 0 && (
        <div className="bar-row bar-head" aria-hidden="true">
          <div style={{ width: 62 }} />
          <div style={{ flex: 1 }} />
          <div style={{ width: 68, textAlign: 'right', whiteSpace: 'nowrap' }}>done / added</div>
        </div>
      )}
      {[...weeks].reverse().map(w => (
        <div className="bar-row" key={w.key}>
          <div style={{ width: 62, textAlign: 'right' }}>W{w.week} '{String(w.year).slice(2)}</div>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div className="bar-track"><div className="bar-fill" style={{ width: (w.scheduled / max * 100) + '%', background: 'var(--wood)' }} /></div>
            <div className="bar-track"><div className="bar-fill" style={{ width: (w.completed / max * 100) + '%', background: 'var(--leaf)' }} /></div>
          </div>
          <div style={{ width: 68, textAlign: 'right', whiteSpace: 'nowrap' }}><span style={{ color: 'var(--green)' }}>{w.completed}</span> / {w.scheduled}</div>
        </div>
      ))}
      </section>
      <section className="panel">
      <div className="panel-label">Recently completed</div>
      {!recent.length && <div className="empty">No completed tasks yet</div>}
      {recent.map(t => (
        <div className="cal-task-row" key={t.id}>
          <span style={{ color: 'var(--green)', fontSize: 12 }}>✓</span>
          <span className="cal-task-name" style={{ color: 'var(--sub)' }}>{t.name}</span>
          <span style={{ fontFamily: 'var(--sans)', fontSize: 10, color: 'var(--sub)' }}>{t.completed_at}</span>
        </div>
      ))}
      </section>
      </div>
    </div>
  )
}
