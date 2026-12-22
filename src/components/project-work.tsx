import type { ChecklistItem, CycleRecord, RecurrenceInfo, WorkTarget } from '@/lib/team-data'
import { formatDateTime, formatDueDate, todayInBusinessTime } from '@/lib/team-projects'
import { checklistProgress, describeRepeat, nextScheduledAfter } from '@/lib/work-schedule'
import {
  addChecklistItem,
  completeCycle,
  deleteChecklistItem,
  saveRecurrence,
  setChecklistItemDone,
  stopRecurrence,
} from '@/app/team/(workspace)/work-actions'

const fieldCls =
  'mt-1 w-full rounded-md border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50 disabled:text-gray-500'
const btn = 'rounded border border-[#e7e2d3] bg-white px-3 py-1.5 font-sans! text-xs font-semibold normal-case! tracking-normal! text-gray-800 hover:border-gray-400'

function Hidden({ target }: { target: WorkTarget }) {
  return 'projectId' in target ? (
    <input type="hidden" name="project_id" value={target.projectId} />
  ) : (
    <input type="hidden" name="task_id" value={target.taskId} />
  )
}

// "Monthly · 21st" next to the due date, and the settings to change it behind it. Only account
// managers and admins (isAdmin here means the permission to change repeats) get the settings.
export function RepeatEditor({
  target,
  repeat,
  dueDate,
  today,
  canChange,
}: {
  target: WorkTarget
  repeat: RecurrenceInfo | null
  dueDate: string | null
  today: string
  canChange: boolean
}) {
  const repeating = repeat?.active === true
  const rule = repeat ? { kind: repeat.cadence_kind, interval: repeat.interval_days, anchor: repeat.anchor_date } : null
  const coming: string[] = []
  if (rule && repeating) {
    let cursor = dueDate ?? today
    for (let i = 0; i < 3; i++) {
      cursor = nextScheduledAfter(rule, cursor)
      coming.push(cursor)
    }
  }

  return (
    <div className="text-sm">
      {rule && repeating ? (
        <p className="text-gray-800">
          Repeats: {describeRepeat(rule)}.{' '}
          <span className="text-xs text-gray-500">
            Always on its scheduled day. Finishing late does not move the next date.
            {coming.length > 0 && ` Next: ${coming.map((d) => formatDueDate(d, today)).join(', ')}.`}
          </span>
        </p>
      ) : (
        <p className="text-gray-500">Does not repeat.</p>
      )}

      {canChange && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-900">
            {repeating ? 'Change how it repeats' : 'Make this repeat'}
          </summary>
          <form action={saveRecurrence} className="mt-2 grid max-w-sm gap-2 rounded-md border border-[#e7e2d3] bg-white p-3">
            <Hidden target={target} />
            <label className="text-xs font-medium text-gray-500">
              How often
              <select name="kind" defaultValue={repeat?.cadence_kind ?? 'weekly'} className={fieldCls}>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month</option>
                <option value="every_n_days">Every N days</option>
              </select>
            </label>
            <label className="text-xs font-medium text-gray-500">
              If every N days, how many
              <input name="interval" type="number" min={1} max={365} defaultValue={repeat?.interval_days ?? ''} className={fieldCls} />
            </label>
            <label className="text-xs font-medium text-gray-500">
              Schedule runs from this date (sets the weekday or day of the month)
              <input name="anchor" type="date" required defaultValue={repeat?.anchor_date ?? dueDate ?? today} className={fieldCls} />
            </label>
            <p className="text-xs text-gray-500">
              If the current due date is not on the new schedule it moves to the next scheduled date. If it is, it stays.
            </p>
            <div>
              <button type="submit" className={btn}>
                Save repeat
              </button>
            </div>
          </form>
          {repeating && (
            <form action={stopRecurrence} className="mt-2">
              <Hidden target={target} />
              <button type="submit" className="font-sans! text-xs normal-case! tracking-normal! text-gray-500 hover:text-gray-900 hover:underline">
                Stop repeating (keeps the history)
              </button>
            </form>
          )}
        </details>
      )}
    </div>
  )
}

// The checklist for the current round, "Finish this round" and the history of earlier rounds.
export function ChecklistBody({
  target,
  items,
  repeat,
  cycles,
  dueDate,
  today,
  canWork,
}: {
  target: WorkTarget
  items: ChecklistItem[]
  repeat: RecurrenceInfo | null
  cycles: CycleRecord[]
  dueDate: string | null
  today: string
  canWork: boolean
}) {
  const progress = checklistProgress(items)
  const open = progress.total - progress.done
  const repeating = repeat?.active === true

  return (
    <div>
      {items.length === 0 ? (
        <p className="text-sm text-gray-500">No checklist yet.</p>
      ) : (
        <ul>
          {items.map((it) => (
            <li key={it.id} className="group/item flex items-center gap-3 border-t border-[#f0ece0] py-2.5 text-sm first:border-t-0">
              <form action={setChecklistItemDone}>
                <Hidden target={target} />
                <input type="hidden" name="item_id" value={it.id} />
                <input type="hidden" name="done" value={it.done ? 'false' : 'true'} />
                <button
                  type="submit"
                  disabled={!canWork}
                  aria-label={it.done ? `Untick: ${it.body}` : `Tick: ${it.body}`}
                  className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[3px] border text-[12px] leading-none ${
                    it.done ? 'border-[#1a1a1a] bg-[#1a1a1a] text-white' : 'border-gray-400 bg-white hover:border-gray-700'
                  } disabled:opacity-60`}
                >
                  {it.done ? '✓' : ''}
                </button>
              </form>
              <span className={`min-w-0 flex-1 ${it.done ? 'text-gray-500 line-through' : 'text-gray-900'}`}>{it.body}</span>
              {it.done && it.done_by_name && it.done_at && (
                <span className="shrink-0 text-xs text-gray-500">
                  {formatDueDate(todayInBusinessTime(new Date(it.done_at)), today)} · {it.done_by_name}
                </span>
              )}
              {canWork && (
                <form action={deleteChecklistItem} className="hidden group-hover/item:block">
                  <Hidden target={target} />
                  <input type="hidden" name="item_id" value={it.id} />
                  <button type="submit" className="font-sans! text-xs normal-case! tracking-normal! text-gray-500 hover:text-gray-900 hover:underline">
                    Remove
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      {canWork && (
        <form action={addChecklistItem} className="mt-3 flex items-end gap-2 border-t border-[#f0ece0] pt-3">
          <Hidden target={target} />
          <input name="body" maxLength={500} placeholder="Add a checklist item" className={fieldCls} />
          <button type="submit" className={btn}>
            Add
          </button>
        </form>
      )}

      {canWork && repeating && dueDate && (
        <form action={completeCycle} className="mt-5 rounded-md border border-[#e7e2d3] bg-white p-4">
          <Hidden target={target} />
          <input type="hidden" name="expected_due" value={dueDate} />
          <p className="text-sm font-semibold text-gray-900">Finish this round</p>
          <p className="mt-1 text-xs text-gray-500">
            Saves this round to the history, clears the checklist and moves to the next due date. Due {formatDueDate(dueDate, today)}.
          </p>
          <label className="mt-3 block text-xs font-medium text-gray-500">
            Report (optional)
            <textarea name="report" rows={3} maxLength={20000} className={fieldCls} placeholder="What you found and did this round" />
          </label>
          {open > 0 && (
            <label className="mt-2 flex items-start gap-2 text-xs text-gray-700">
              <input type="checkbox" name="confirm_unticked" className="mt-0.5" />
              <span>
                Finish anyway, even though {open} {open === 1 ? 'item is' : 'items are'} not ticked.
              </span>
            </label>
          )}
          <button type="submit" className="mt-3 rounded bg-[#1a1a1a] px-4 py-1.5 font-sans! text-sm font-semibold normal-case! tracking-normal! text-white hover:bg-black">
            Finish this round
          </button>
        </form>
      )}

      {cycles.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs text-gray-500 hover:text-gray-900">
            Past rounds ({cycles.length})
          </summary>
          <ul className="mt-2">
            {cycles.map((c) => (
              <li key={c.id} className="border-t border-[#f0ece0] py-3 text-sm">
                <p className="font-medium text-gray-900">
                  Round {c.cycle_number}
                  <span className="ml-2 font-normal text-gray-500">
                    due {c.due_date ? formatDueDate(c.due_date, today) : 'no date'}, finished {formatDateTime(c.completed_at)} by {c.completed_by_name}
                  </span>
                </p>
                {c.late_days > 0 && (
                  <p className="mt-0.5 text-xs text-red-700">
                    {c.late_days} {c.late_days === 1 ? 'day' : 'days'} late
                  </p>
                )}
                {c.skipped_count > 0 && (
                  <p className="mt-0.5 text-xs text-gray-500">
                    {c.skipped_count} missed {c.skipped_count === 1 ? 'date was' : 'dates were'} skipped
                    {c.skipped_dates.length > 0 ? `: ${c.skipped_dates.map((d) => formatDueDate(d, today)).join(', ')}` : ''}.
                  </p>
                )}
                {c.report && <p className="mt-2 whitespace-pre-wrap text-gray-800">{c.report}</p>}
                {c.checklist.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs text-gray-500">
                    {c.checklist.map((x, i) => (
                      <li key={i}>
                        {x.done ? '✓' : '○'} {x.text}
                        {x.done && x.done_by ? ` (${x.done_by})` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
