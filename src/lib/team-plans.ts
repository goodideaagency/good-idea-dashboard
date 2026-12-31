import { createAdminClient } from '@/lib/supabase/admin'
import { activePlans } from '@/lib/team-scope'
import type { TeamProject } from '@/lib/team-projects'

// Which of the accounts a person can already open are actively managed. It reads with the server key,
// so it only ever answers about the accounts and projects passed in (which access rules produced).
export async function getActivePlans(accountIds: string[], projects: TeamProject[]): Promise<Map<string, string[]>> {
  const db = createAdminClient()
  const [recurring, subs] = await Promise.all([
    db.from('work_recurrence').select('project_id').eq('active', true).not('project_id', 'is', null),
    accountIds.length
      ? db.from('subscriptions').select('account_id, product_name').in('account_id', accountIds).in('status', ['active', 'trialing', 'past_due'])
      : Promise.resolve({ data: [], error: null }),
  ])
  if (recurring.error) throw new Error(`Could not load repeating work: ${recurring.error.message}`)
  if (subs.error) throw new Error(`Could not load subscriptions: ${subs.error.message}`)
  const allowed = new Set(accountIds)
  return activePlans(
    projects.filter((p) => allowed.has(p.account_id)),
    new Set((recurring.data ?? []).map((r) => r.project_id as string)),
    (subs.data ?? []) as { account_id: string; product_name: string | null }[],
  )
}
