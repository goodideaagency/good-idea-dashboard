import { Avatar } from '@/components/team-ui'
import type { ChecklistItem, CycleRecord, InternalTask, RecurrenceInfo } from '@/lib/team-data'
import { checklistProgress } from '@/lib/work-schedule'
import { completeCycle, setTaskStatus } from '@/app/team/(workspace)/work-actions'
import { PPSection } from './section'
import { CheckRows, PastRounds } from './checklist'
import { dueWord, shortDate, shortRepeat } from './format'
import { PPPill } from './pill'

const CAL = (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="4.5" y="5.5" width="15" height="14" rx="2" />
    <path d="M4.5 10h15M9 3.5v4M15 3.5v4" />
  </svg>
)

// The monthly audit, a blue card above the checklist for account managers and admins (decision
// 0013). It is its own checklist with its own due date, kept as an internal task and linked to
// this project. Ticking, finishing and starting it all return to this page.
export function AuditCard({
  projectId,
  audit,
  items,
  cycles,
  repeat,
  status,
  assignee,
  canWork,
  today,
  startId,
}: {
  projectId: string
  audit: InternalTask
  items: ChecklistItem[]
  cycles: CycleRecord[]
  repeat: RecurrenceInfo | null
  status: { key: string; label: string; color: string | null } | null
  assignee: string | null
  canWork: boolean
  today: string
  startId: string | undefined
}) {
  const progress = checklistProgress(items)
  const scheduled = status?.key === 'scheduled'
  const target = { taskId: audit.id }
  const repeating = repeat?.active ? repeat : null

  return (
    <PPSection
      id="c-audit"
      title="Monthly audit"
      count={scheduled ? undefined : `${progress.done} of ${progress.total}`}
      className="pp-audit"
      aside={<span className="pp-team">Account managers only</span>}
    >
      <div className="pp-aumeta">
        {status && <PPPill color={status.color} label={status.label} light />}
        {assignee && (
          <span className="pp-it2" title="Assigned automatically to this project's account manager">
            <Avatar name={assignee} size={24} />
            <span>{assignee}</span>
          </span>
        )}
        {audit.due_date && (
          <span className="pp-it2">
            {CAL}
            <span>Due {audit.due_date === today || dueWord(audit.due_date, today) === 'Tomorrow' ? dueWord(audit.due_date, today).toLowerCase() : shortDate(audit.due_date)}</span>
            {repeating && <span style={{ color: '#6b7280' }}>{shortRepeat(repeating)}</span>}
          </span>
        )}
      </div>

      {scheduled ? (
        <div className="pp-ausch">
          <span>
            {cycles.length ? 'Finished. ' : ''}The next audit {audit.due_date ? `is due ${shortDate(audit.due_date)}` : 'has no due date yet'}.
          </span>
          {canWork && startId && (
            <form action={setTaskStatus}>
              <input type="hidden" name="task_id" value={audit.id} />
              <input type="hidden" name="return_project" value={projectId} />
              <input type="hidden" name="status_id" value={startId} />
              <button type="submit" className="pp-btn-s">
                Start now
              </button>
            </form>
          )}
        </div>
      ) : (
        <>
          <CheckRows target={target} items={items} canWork={canWork} returnProject={projectId} />
          {canWork && repeating && audit.due_date && (
            <div className="pp-aufoot">
              <form action={completeCycle}>
                <input type="hidden" name="task_id" value={audit.id} />
                <input type="hidden" name="return_project" value={projectId} />
                <input type="hidden" name="expected_due" value={audit.due_date} />
                <button type="submit" className="pp-btn-d">
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 8, verticalAlign: -2 }} aria-hidden>
                    <path d="M5 12.5l4.5 4.5L19 7" />
                  </svg>
                  Mark audit done
                </button>
              </form>
            </div>
          )}
        </>
      )}
      <PastRounds cycles={cycles} noun="audits" />
    </PPSection>
  )
}
