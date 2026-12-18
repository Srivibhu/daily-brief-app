import TaskCard from './TaskCard'
import PixelIcon from './PixelIcon'

const ROWS_SHOWN = 3   // under the featured task; the rest sit behind "N more"

// Tasks grouped by category. Each category is one parchment panel (a quest log): the next-up task on top,
// then compact rows. The panel is the only frame; the tasks inside it are not boxes of their own.
export default function CategoryStacks({ groups, expanded, onToggleExpand, onOpen, onProgress, sparkId = null }) {
  return (
    <div className="stacks">
      {groups.map(g => {
        const open = expanded.has(g.name)
        const [top, ...rest] = g.tasks
        const shown = open ? rest : rest.slice(0, ROWS_SHOWN)
        const hidden = rest.length - shown.length
        const card = (t, variant) => <TaskCard key={t.id} task={t} variant={variant} spark={t.id === sparkId} onOpen={() => onOpen(t.id)} onProgress={onProgress} />
        return (
          <section key={g.name} className={`qlog${open ? ' open' : ''}`} style={{ '--cat': g.color }} aria-label={g.name}>
            <header className="qlog-head">
              <span className="qlog-flag" aria-hidden="true" />
              <h3>{g.name}</h3>
              <span className="qlog-count" aria-label={`${g.tasks.length} open`}>{g.tasks.length}</span>
            </header>
            {card(top, 'next')}
            {shown.length > 0 && <ul className="qlog-rows">{shown.map(t => card(t, 'row'))}</ul>}
            {rest.length > ROWS_SHOWN && (
              <button className="qlog-more" aria-expanded={open} onClick={() => onToggleExpand(g.name)}>
                <PixelIcon name={open ? 'up' : 'down'} size={10} />
                {open ? 'Show less' : `${hidden} more`}
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}
