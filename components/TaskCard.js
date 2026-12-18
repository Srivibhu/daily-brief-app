import PixelIcon from './PixelIcon'
import { PearlIcon } from './Wallet'
import { statusOf, urgencyInfo, stripHtml, PRIORITY_LABELS, safeHref } from '../lib/util'
import { TASKS_PER_PEARL } from '../lib/shop'

// Short label for a repeating task, e.g. "Daily", "Every 2 days", "Weekly", "Every 3 wk"
function repeatLabel(t) {
  if (!t.repeat_type || t.repeat_type === 'none') return ''
  const n = t.repeat_interval || 1
  if (t.repeat_type === 'daily') return n === 1 ? 'Daily' : `Every ${n} days`
  return n === 1 ? 'Weekly' : `Every ${n} wk`
}

// A task inside its category's quest log. variant="next" is the featured top entry (notes, link, progress);
// variant="row" is a compact line. Everything else (history, tags, editing the percent) is in the detail sheet.
export default function TaskCard({ task: t, variant = 'row', onOpen, onProgress, spark = false }) {
  const s = statusOf(t), u = urgencyInfo(t.due)
  const done = s === 'done', next = variant === 'next'
  const rep = repeatLabel(t)
  const stop = e => e.stopPropagation()
  // one colour rule: red = overdue, amber = due today, everything else stays neutral
  const urg = !done && u ? (u.diff < 0 ? 'overdue' : u.diff === 0 ? 'today' : '') : ''
  const dueLabel = done || !u ? '' : u.label + (u.diff === 0 && t.due_time ? ` · ${t.due_time.slice(0, 5)}` : '')
  const started = t.progress > 0 && t.progress < 100
  const notes = next ? stripHtml(t.notes) : ''
  const Tag = next ? 'div' : 'li'
  const label = `${t.name}, ${t.progress}% done${dueLabel ? ', ' + dueLabel : ''}${t.priority ? ', ' + PRIORITY_LABELS[t.priority] : ''}${rep ? ', repeats ' + rep : ''}`

  return (
    <Tag className={`${next ? 'qnext' : 'qrow'} is-${s}${urg ? ' urg-' + urg : ''}${spark ? ' intro-spark' : ''}`} tabIndex={0}
      onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() }} aria-label={label}>
      <button className={`card-check ${s}`} aria-label={done ? 'Mark incomplete' : 'Mark complete'}
        onClick={e => { stop(e); onProgress(t.id, done ? 0 : 100) }} />

      <div className="qmain">
        <span className="qtitle">
          {t.priority && t.priority !== 'p3' && <i className={`qprio ${t.priority}`} title={PRIORITY_LABELS[t.priority]} aria-hidden="true" />}
          {t.name}
        </span>
        {notes && <p className="qnotes">{notes}</p>}
        {next && (t.priority || safeHref(t.link)) && (
          <div className="qmeta">
            {t.priority && <span className={`prio prio-${t.priority}`}>{PRIORITY_LABELS[t.priority]}</span>}
            {safeHref(t.link) && <a href={safeHref(t.link)} target="_blank" rel="noopener noreferrer" onClick={stop}>Link <PixelIcon name="ext" size={9} /></a>}
          </div>
        )}
        {next && started && (
          <div className="card-prog">
            <div className="card-prog-track"><div className="card-prog-fill" style={{ width: t.progress + '%' }} /></div>
            <span className="qpct">{t.progress}%</span>
          </div>
        )}
      </div>

      <div className="qside">
        {dueLabel && <span className={`qdue ${urg}`}>{dueLabel}</span>}
        {rep && <span className="qrepeat" title={`Repeats ${rep.toLowerCase()}`}><PixelIcon name="repeat" size={11} />{next && <span>{rep}</span>}</span>}
        {!next && started && (
          <span className="pips" title={`${t.progress}% done`} aria-hidden="true">
            {[0, 1, 2, 3, 4].map(i => <i key={i} className={i < Math.ceil(t.progress / 20) ? 'on' : ''} />)}
          </span>
        )}
      </div>

      {done && <span className="qpearl" aria-hidden="true"><PearlIcon />+1/{TASKS_PER_PEARL}</span>}
    </Tag>
  )
}
