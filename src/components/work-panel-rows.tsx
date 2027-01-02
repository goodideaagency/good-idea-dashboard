'use client'

import type { ChecklistItem, WorkTarget } from '@/lib/team-data'
import { formatDateTime } from '@/lib/team-projects'
import { useShownItems, useTicks } from '@/components/use-ticks'
import { deleteChecklistItem } from '@/app/team/(workspace)/work-actions'

// The checklist of an internal task. Ticks show at once and save behind the scenes.
export function PanelRows({ target, items, canWork }: { target: WorkTarget; items: ChecklistItem[]; canWork: boolean }) {
  const { shown, toggle, failed } = useTicks(items)
  return (
    <>
      <ul className="mt-2 space-y-1.5">
        {shown.map((it) => (
          <li key={it.id} className="flex items-start gap-2 text-sm">
            <button
              type="button"
              disabled={!canWork}
              onClick={() => toggle(it)}
              aria-label={it.done ? `Untick: ${it.body}` : `Tick: ${it.body}`}
              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center border text-[11px] leading-none ${
                it.done ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-400 bg-white'
              } disabled:opacity-60`}
            >
              {it.done ? '✓' : ''}
            </button>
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
                {'projectId' in target ? <input type="hidden" name="project_id" value={target.projectId} /> : <input type="hidden" name="task_id" value={target.taskId} />}
                <input type="hidden" name="item_id" value={it.id} />
                <button type="submit" className="text-xs text-gray-500 underline underline-offset-2 hover:text-gray-900">
                  Remove
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {failed}
        </p>
      )}
    </>
  )
}

// Only asked while something is still unticked.
export function FinishAnyway({ items }: { items: ChecklistItem[] }) {
  const open = useShownItems(items).filter((i) => !i.done).length
  if (open === 0) return null
  return (
    <label className="mt-2 flex items-start gap-2 text-xs text-gray-700">
      <input type="checkbox" name="confirm_unticked" className="mt-0.5" />
      <span>
        Finish anyway, even though {open} {open === 1 ? 'item is' : 'items are'} not ticked.
      </span>
    </label>
  )
}
