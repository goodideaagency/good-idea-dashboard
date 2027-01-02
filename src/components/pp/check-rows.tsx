'use client'

import type { ChecklistItem, WorkTarget } from '@/lib/team-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { shortDate } from './format'
import { useTicks } from '@/components/use-ticks'
import { addChecklistItem, deleteChecklistItem } from '@/app/team/(workspace)/work-actions'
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
  const { shown, toggle, failed } = useTicks(items)
  return (
    <div>
      {shown.map((it) => (
        <div key={it.id} className={`pp-ck pp-ckx${it.done ? ' pp-done' : ''}`}>
          <div className="pp-tickf">
            <button type="button" className="pp-ckb" disabled={!canWork} onClick={() => toggle(it)} aria-label={it.done ? `Untick: ${it.body}` : `Tick: ${it.body}`}>
              <span className="pp-box">{it.done ? CHECK_SM : null}</span>
              <span className="pp-t">{it.body}</span>
              {it.done && it.done_by_name && it.done_at && (
                <span className="pp-w">
                  {shortDate(todayInBusinessTime(new Date(it.done_at)))} · {it.done_by_name}
                </span>
              )}
            </button>
          </div>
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
      {failed && (
        <p role="alert" style={{ color: '#b91c1c', fontSize: 13, margin: '6px 0' }}>
          {failed}
        </p>
      )}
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
