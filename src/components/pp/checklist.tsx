import type { ChecklistItem, CycleRecord, WorkTarget } from '@/lib/team-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { shortDate } from './format'
import { addChecklistItem, deleteChecklistItem, setChecklistItemDone } from '@/app/team/(workspace)/work-actions'
import { CHECK_SM } from './pill'

function Hidden({ target, returnProject }: { target: WorkTarget; returnProject?: string }) {
  return (
    <>
      {'projectId' in target ? <input type="hidden" name="project_id" value={target.projectId} /> : <input type="hidden" name="task_id" value={target.taskId} />}
      {returnProject && <input type="hidden" name="return_project" value={returnProject} />}
    </>
  )
}

// The tick rows of one checklist (a project's, or the monthly audit's), as in the mockup: a square
// box, the text, and on the right who ticked it and when. Click a row to tick or untick it.
// The last row is an empty "add an item" line.
export function CheckRows({
  target,
  items,
  canWork,
  returnProject,
}: {
  target: WorkTarget
  items: ChecklistItem[]
  canWork: boolean
  returnProject?: string
}) {
  return (
    <div>
      {items.map((it) => (
        <div key={it.id} className={`pp-ck pp-ckx${it.done ? ' pp-done' : ''}`}>
          <form action={setChecklistItemDone} className="pp-tickf">
            <Hidden target={target} returnProject={returnProject} />
            <input type="hidden" name="item_id" value={it.id} />
            <input type="hidden" name="done" value={it.done ? 'false' : 'true'} />
            <button type="submit" className="pp-ckb" disabled={!canWork} aria-label={it.done ? `Untick: ${it.body}` : `Tick: ${it.body}`}>
              <span className="pp-box">{it.done ? CHECK_SM : null}</span>
              <span className="pp-t">{it.body}</span>
              {it.done && it.done_by_name && it.done_at && (
                <span className="pp-w">
                  {shortDate(todayInBusinessTime(new Date(it.done_at)))} · {it.done_by_name}
                </span>
              )}
            </button>
          </form>
          {canWork && (
            <form action={deleteChecklistItem}>
              <Hidden target={target} returnProject={returnProject} />
              <input type="hidden" name="item_id" value={it.id} />
              <button type="submit" className="pp-rm" aria-label={`Remove: ${it.body}`} title="Remove this item">
                ×
              </button>
            </form>
          )}
        </div>
      ))}
      {canWork && (
        <form action={addChecklistItem} className="pp-ck pp-addrow">
          <Hidden target={target} returnProject={returnProject} />
          <span className="pp-box" aria-hidden />
          <input name="body" className="pp-addin" maxLength={500} placeholder="Add an item" aria-label="Add a checklist item" autoComplete="off" />
        </form>
      )}
    </div>
  )
}

// "Past rounds (3)": one line per finished round, with the report and anything late underneath.
export function PastRounds({ cycles, noun }: { cycles: CycleRecord[]; noun: string }) {
  if (cycles.length === 0) return null
  return (
    <details className="pp-rounds">
      <summary>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#9ca3af' }} aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
        <span>
          Past {noun} ({cycles.length})
        </span>
      </summary>
      {cycles.map((c) => {
        const done = c.checklist.filter((x) => x.done).length
        return (
          <div key={c.id} className="pp-rrow">
            <div className="pp-top">
              <span>
                {shortDate(c.due_date ?? c.completed_on)} · {done} of {c.checklist.length}
              </span>
              <span>{c.completed_by_name}</span>
            </div>
            {c.late_days > 0 && (
              <div className="pp-rep" style={{ color: '#b91c1c' }}>
                {c.late_days} {c.late_days === 1 ? 'day' : 'days'} late
              </div>
            )}
            {c.report && <div className="pp-rep">{c.report}</div>}
          </div>
        )
      })}
    </details>
  )
}
