import { createClient } from '@/lib/supabase/server'
import { listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { openableScope, withoutArchived } from '@/lib/team-scope'
import { listArchivedIds } from '@/lib/team-archive'
import { dueLabel } from '@/lib/work-board'
import type { NotifRow, TeamNotifType } from '@/lib/team-notification-feed'

// The signed-in team member's notifications (rows are written by the database, migration 0037).
// Anything about a project they can no longer see is left out, here and in the menu count.

type Raw = {
  id: string; team_type: TeamNotifType; title: string; body: string | null; url: string | null
  actor_name: string | null; task_id: string | null; created_at: string; read_at: string | null
}

async function ownRows(userId: string): Promise<Raw[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('notifications')
    .select('id, team_type, title, body, url, actor_name, task_id, created_at, read_at')
    .eq('user_id', userId)
    .not('team_type', 'is', null)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  return (data ?? []) as Raw[]
}

export async function unreadTeamNotifications(userId: string, visibleProjectIds: Set<string>): Promise<number> {
  return (await ownRows(userId)).filter((n) => !n.read_at && visibleProjectIds.has(n.task_id ?? '')).length
}

export async function listTeamNotifications(userId: string, today: string): Promise<NotifRow[]> {
  const [raw, everyProject, granted, grantedAccounts, archived] = await Promise.all([
    ownRows(userId), listTeamProjects(), listVisibleAgencies(), listVisibleAccounts(), listArchivedIds(),
  ])
  // Work for an archived agency or account is out of sight here too.
  const projects = withoutArchived(everyProject, archived)
  const { agencies, accounts } = openableScope(granted, grantedAccounts, projects)
  const byId = new Map(projects.map((p) => [p.id, p]))

  return raw.flatMap((n) => {
    const p = byId.get(n.task_id ?? '')
    if (!p) return []
    const meta = [
      accounts.find((a) => a.id === p.account_id)?.name,
      agencies.find((a) => a.id === p.agency_id)?.name,
      // Monthly services use the same alert but start as Ongoing: nothing to scope.
      n.team_type === 'request' && p.client_status_key !== 'ongoing' ? 'Needs scoping' : null,
      n.team_type === 'ready' ? 'Our work is complete' : null,
      n.team_type === 'active' && p.internal_due_date ? `Due ${dueLabel(p.internal_due_date, today)}` : null,
    ].filter(Boolean).join(' · ')
    return [{
      id: n.id, type: n.team_type, title: n.title, body: n.body, href: n.url ?? `/team/projects/${p.id}`,
      actor: n.actor_name, projectTitle: p.title, meta, createdAt: n.created_at, read: !!n.read_at,
    }]
  })
}
