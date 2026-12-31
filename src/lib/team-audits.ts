import { createClient } from '@/lib/supabase/server'
import { listInternalTasks, listStatuses, listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { openableScope, withoutArchived } from '@/lib/team-scope'
import { listArchivedIds } from '@/lib/team-archive'
import { addDays } from '@/lib/work-board'
import type { AuditRow } from '@/lib/audit-board'

// Every audit the signed-in person may see, plus the rounds finished in the last 60 days.
// All reads go through their own session, so the database decides what comes back.
export async function listAuditRows(today: string): Promise<AuditRow[]> {
  const [tasks, statuses, projects, granted, grantedAccounts, archived] = await Promise.all([
    listInternalTasks(), listStatuses('internal'), listTeamProjects(), listVisibleAgencies(), listVisibleAccounts(), listArchivedIds(),
  ])
  const audits = withoutArchived(tasks.filter((t) => t.origin === 'audit'), archived)
  if (audits.length === 0) return []

  const supabase = await createClient()
  const ids = audits.map((t) => t.id)
  const [items, cycles] = await Promise.all([
    supabase.from('checklist_items').select('task_id, done').in('task_id', ids),
    supabase
      .from('work_cycles')
      .select('id, task_id, due_date, completed_on, checklist')
      .in('task_id', ids)
      .gte('completed_on', addDays(today, -60)),
  ])
  if (items.error) throw new Error(`Could not load the audit checklists: ${items.error.message}`)
  if (cycles.error) throw new Error(`Could not load finished audits: ${cycles.error.message}`)

  const { agencies, accounts } = openableScope(granted, grantedAccounts, projects)
  const key = new Map(statuses.map((s) => [s.id, s.key]))
  const where = new Map(
    audits.map((t) => {
      const p = projects.find((x) => x.id === t.project_id)
      return [t.id, {
        href: p ? `/team/projects/${p.id}` : `/team/tasks/${t.id}`,
        title: p?.title ?? t.title,
        accountName: p?.account_name ?? accounts.find((a) => a.id === t.account_id)?.name ?? '',
        accountHref: `/team/agencies/${t.agency_id}?account=${t.account_id}`,
        agencyName: p?.agency_name ?? agencies.find((a) => a.id === t.agency_id)?.name ?? '',
      }]
    }),
  )

  const current: AuditRow[] = audits.map((t) => {
    const list = (items.data ?? []).filter((i) => i.task_id === t.id)
    return {
      id: t.id,
      ...where.get(t.id)!,
      status: key.get(t.status_id) ?? 'to_do',
      done: list.filter((i) => i.done).length,
      total: list.length,
      due: t.due_date,
    }
  })
  const finished: AuditRow[] = (cycles.data ?? []).map((c) => {
    const list = Array.isArray(c.checklist) ? (c.checklist as { done?: boolean }[]) : []
    return {
      id: c.id as string,
      ...where.get(c.task_id as string)!,
      status: 'complete',
      done: list.filter((i) => i.done).length,
      total: list.length,
      due: (c.due_date as string | null) ?? (c.completed_on as string),
    }
  })
  return [...current, ...finished]
}
