import { getRecurrence, listChecklist, listCycles, type WorkTarget } from '@/lib/team-data'
import { formatDateTime, formatDueDate } from '@/lib/team-projects'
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
  'mt-1 w-full border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50 disabled:text-gray-500'
const labelCls = 'block text-xs font-medium uppercase tracking-wide text-gray-500 font-mono'
const smallBtn = 'border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-[#f6f1e4]'

function Hidden({ target }: { target: WorkTarget }) {
  return 'projectId' in target ? (
    <input type="hidden" name="project_id" value={target.projectId} />
  ) : (
    <input type="hidden" name="task_id" value={target.taskId} />
  )
}

// The repeat settings, the checklist, "Finish this round" and the history for one project or task.
// Only shown to people the database lets read them; the buttons shown depend on role, but the
// database makes the real decision either way.
export async function WorkPanel({
  target,
  dueDate,
  today,
  canWork,
  isAdmin,
}: {
  target: WorkTarget
  dueDate: string | null
  today: string
  canWork: boolean // may tick, add and finish
  isAdmin: boolean // may change repeat settings
}) {
  const [items, repeat, cycles] = await Promise.all([listChecklist(target), getRecurrence(target), listCycles(target)])
  const progress = checklistProgress(items)
  const open = progress.total - progress.done
  const repeating = repeat?.active === true
  const rule = repeat ? { kind: repeat.cadence_kind, interval: repeat.interval_days, anchor: repeat.anchor_date } : null
  // After the current due date, the next few scheduled dates. (Starting from today would list the day the
  // schedule began, which is not a due date.)
  const coming: string[] = []
  if (rule && repeating) {
    let cursor = dueDate ?? today
    for (let i = 0; i < 3; i++) {
      cursor = nextScheduledAfter(rule, cursor)
      coming.push(cursor)
    }
  }

  return (
    <div className="space-y-5">
      {/* ---------- repeat ---------- */}
      <div>
        <p className={labelCls}>Repeats</p>
        {rule && repeating ? (
          <div className="mt-1 text-sm text-gray-800">
            <p>{describeRepeat(rule)}.</p>
            <p className="mt-0.5 text-xs text-gray-500">
              Always on its scheduled day. Finishing late does not move the next date.
              {coming.length > 0 && ` After the current due date: ${coming.map((d) => formatDueDate(d, today)).join(', ')}.`}
            </p>
          </div>
        ) : (
          <p className="mt-1 text-sm text-gray-500">Does not repeat.</p>
        )}

        {isAdmin && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-gray-600 underline underline-offset-2">
              {repeating ? 'Change how it repeats' : 'Make this repeat'}
            </summary>
            <form action={saveRecurrence} className="mt-2 grid max-w-md gap-2 border border-[#e7e2d3] bg-white p-3">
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
              <div className="flex gap-2">
                <button type="submit" className={smallBtn}>
                  Save repeat
                </button>
              </div>
            </form>
            {repeating && (
              <form action={stopRecurrence} className="mt-2">
                <Hidden target={target} />
                <button type="submit" className="text-xs text-gray-600 underline underline-offset-2 hover:text-gray-900">
                  Stop repeating (keeps the history)
                </button>
              </form>
            )}
          </details>
        )}
      </div>

      {/* ---------- checklist ---------- */}
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <p className={labelCls}>Checklist</p>
          {progress.total > 0 && (
            <span className="font-mono text-[10px] uppercase tracking-wide text-gray-500">
              {progress.done} of {progress.total} done
            </span>
          )}
        </div>
        {items.length === 0 ? (
          <p className="mt-1 text-sm text-gray-500">No checklist yet.</p>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {items.map((it) => (
              <li key={it.id} className="flex items-start gap-2 text-sm">
                <form action={setChecklistItemDone}>
                  <Hidden target={target} />
                  <input type="hidden" name="item_id" value={it.id} />
                  <input type="hidden" name="done" value={it.done ? 'false' : 'true'} />
                  <button
                    type="submit"
                    disabled={!canWork}
                    aria-label={it.done ? `Untick: ${it.body}` : `Tick: ${it.body}`}
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border text-[11px] leading-none ${
                      it.done ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-400 bg-white'
                    } disabled:opacity-60`}
                  >
                    {it.done ? '✓' : ''}
                  </button>
                </form>
                <div className="min-w-0 flex-1">
                  <span className={it.done ? 'text-gray-500 line-through' : ''}>{it.body}</span>
                  {it.done && it.done_by_name && it.done_at && (
                    <span className="ml-2 text-xs text-gray-500">
                      {it.done_by_name}, {formatDateTime(it.done_at)}
                    </span>
                  )}
                </div>
                {canWork && (
                  <form action={deleteChecklistItem}>
                    <Hidden target={target} />
                    <input type="hidden" name="item_id" value={it.id} />
                    <button type="submit" className="text-xs text-gray-500 underline underline-offset-2 hover:text-gray-900">
                      Remove
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canWork && (
          <form action={addChecklistItem} className="mt-3 flex items-end gap-2">
            <Hidden target={target} />
            <input name="body" maxLength={500} placeholder="Add a checklist item" className={fieldCls} />
            <button type="submit" className={smallBtn}>
              Add
            </button>
          </form>
        )}
      </div>

      {/* ---------- finish this round ---------- */}
      {canWork && repeating && dueDate && (
        <form action={completeCycle} className="border border-[#e7e2d3] bg-white p-3">
          <Hidden target={target} />
          <input type="hidden" name="expected_due" value={dueDate} />
          <p className={labelCls}>Finish this round</p>
          <p className="mt-1 text-xs text-gray-500">
            Saves this round to the history, clears the checklist and sets the next due date. Due {formatDueDate(dueDate, today)}.
          </p>
          <label className="mt-2 block text-xs font-medium text-gray-500">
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
          <button type="submit" className={`${smallBtn} mt-3`}>
            Finish this round
          </button>
        </form>
      )}

      {/* ---------- history ---------- */}
      {cycles.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-gray-600 underline underline-offset-2">
            History ({cycles.length} {cycles.length === 1 ? 'round' : 'rounds'})
          </summary>
          <ul className="mt-2 space-y-3">
            {cycles.map((c) => (
              <li key={c.id} className="border border-[#e7e2d3] bg-white p-3 text-sm">
                <p className="font-medium">
                  Round {c.cycle_number}
                  <span className="ml-2 font-normal text-gray-600">
                    due {c.due_date ? formatDueDate(c.due_date, today) : 'no date'}, finished {formatDateTime(c.completed_at)} by {c.completed_by_name}
                  </span>
                </p>
                {c.late_days > 0 && (
                  <p className="mt-0.5 text-xs text-red-700">
                    {c.late_days} {c.late_days === 1 ? 'day' : 'days'} late
                  </p>
                )}
                {c.skipped_count > 0 && (
                  <p className="mt-0.5 text-xs text-gray-600">
                    {c.skipped_count} missed {c.skipped_count === 1 ? 'date was' : 'dates were'} skipped
                    {c.skipped_dates.length > 0 && c.skipped_dates.length < c.skipped_count ? ` (the ${c.skipped_dates.length} most recent are listed)` : ''}
                    {c.skipped_dates.length > 0 ? `: ${c.skipped_dates.map((d) => formatDueDate(d, today)).join(', ')}` : ''}.
                  </p>
                )}
                {c.report && <p className="mt-2 whitespace-pre-wrap text-gray-800">{c.report}</p>}
                {c.checklist.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs text-gray-600">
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
