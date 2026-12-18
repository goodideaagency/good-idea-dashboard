import type { SupabaseClient } from '@supabase/supabase-js'
import { formatDueDate, todayInBusinessTime } from './team-projects'

// Finishing one round of repeating work. Shared by the "Finish this round" button and by choosing
// "Complete" in the internal status box of a repeating project, so both do exactly the same thing.
// The database records the round, clears the checklist and sets the next due date in one step
// (complete_work_cycle in migration 0030); this only checks the input and words the result.

export type FinishResult = { ok: true; message: string } | { ok: false; error: string }

export const REFUSED = 'That change is not allowed for your role or access.'

export function plainDbError(message: string): string {
  return message.includes('row-level security') || message.includes('permission denied') ? REFUSED : message
}

export async function finishCycle(
  supabase: SupabaseClient,
  target: { projectId: string | null; taskId: string | null },
  expectedDue: string | null,
  report: string,
  confirmUnticked: boolean
): Promise<FinishResult> {
  if (!expectedDue) return { ok: false, error: 'This item has no due date to finish. Reload the page and try again.' }
  if (report.length > 20000) return { ok: false, error: 'The report is too long (20,000 characters at most).' }

  const col = target.projectId ? 'project_id' : 'task_id'
  const id = (target.projectId ?? target.taskId) as string
  const { data: items, error: readErr } = await supabase.from('checklist_items').select('done').eq(col, id)
  if (readErr) return { ok: false, error: plainDbError(readErr.message) }
  const open = (items ?? []).filter((i: { done: boolean }) => !i.done).length
  if (open > 0 && !confirmUnticked) {
    return {
      ok: false,
      error: `${open} checklist ${open === 1 ? 'item is' : 'items are'} not ticked. Tick ${open === 1 ? 'it' : 'them'}, or choose “finish anyway”.`,
    }
  }

  const { data, error } = await supabase.rpc('complete_work_cycle', {
    p_project: target.projectId,
    p_task: target.taskId,
    p_expected_due: expectedDue,
    p_report: report || null,
  })
  if (error) return { ok: false, error: plainDbError(error.message) }
  const r = data as { already_done: boolean; next_due: string | null; cycle_number: number; skipped_count?: number } | null
  if (!r) return { ok: false, error: 'Something went wrong. Nothing was changed.' }
  if (r.already_done) return { ok: false, error: 'Someone already finished this round. The page now shows the next one.' }
  const skipped = r.skipped_count ?? 0
  return {
    ok: true,
    message: `Round ${r.cycle_number} saved to the history. Next due ${r.next_due ? formatDueDate(r.next_due, todayInBusinessTime()) : 'not set'}.${
      skipped > 0 ? ` ${skipped} missed ${skipped === 1 ? 'date was' : 'dates were'} skipped.` : ''
    }`,
  }
}
