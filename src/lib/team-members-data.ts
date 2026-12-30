// What the Team page shows. Staff, access and projects are read as the signed-in person, so the
// database's own rules apply; only the login details (email, last sign in) need the server key.
// CALL ONLY after checking that the viewer is a Super Admin.

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import type { Member, MemberRole, TreeAgency } from '@/lib/team-members'

export async function listLogins() {
  const db = createAdminClient()
  const all = []
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error(`Could not load logins: ${error.message}`)
    all.push(...data.users)
    if (data.users.length < 1000) break
  }
  return all
}

export async function loadTeam(meId: string): Promise<{ members: Member[]; tree: TreeAgency[] }> {
  const supabase = await createClient()
  const [staffRes, grantRes, agencies, accounts, projects, logins] = await Promise.all([
    supabase.from('staff').select('user_id, display_name, role, active').order('display_name'),
    supabase.from('staff_grants').select('staff_user_id, agency_id, account_id, project_id, level'),
    listVisibleAgencies(),
    listVisibleAccounts(),
    listTeamProjects(),
    listLogins(),
  ])
  if (staffRes.error || grantRes.error) throw new Error('Could not load the team.')
  const grants = grantRes.data ?? []
  const login = new Map(logins.map((u) => [u.id, u]))

  const members: Member[] = (staffRes.data ?? []).map((s) => {
    const mine = grants.filter((g) => g.staff_user_id === s.user_id)
    const assigned = projects.filter(
      (p) => p.client_assignee === s.user_id || p.internal_assignees.some((a) => a.user_id === s.user_id)
    )
    const u = login.get(s.user_id)
    return {
      id: s.user_id,
      name: s.display_name,
      email: u?.email ?? '',
      role: s.role as MemberRole,
      active: s.active,
      granted: mine.map((g) => (g.agency_id ?? g.account_id ?? g.project_id) as string),
      manages: mine.filter((g) => g.agency_id && g.level === 'manage').map((g) => g.agency_id as string),
      assigned: assigned.map((p) => p.id),
      openProjects: assigned.filter((p) => !p.client_status_done).length,
      lastSignIn: u?.last_sign_in_at ?? null,
      me: s.user_id === meId,
    }
  })

  // Finished projects and archived agencies or clients are left out unless someone holds them.
  const held = new Set(members.flatMap((m) => [...m.granted, ...m.assigned]))
  const tree: TreeAgency[] = agencies.flatMap((a) => {
    const clients = accounts
      .filter((c) => c.agency_id === a.id)
      .flatMap((c) => {
        const own = projects
          .filter((p) => p.account_id === c.id && (!p.client_status_done || held.has(p.id)))
          .map((p) => ({ id: p.id, name: p.title }))
        const keep = !c.archived || held.has(c.id) || own.some((p) => held.has(p.id))
        return keep ? [{ id: c.id, name: c.name, projects: own }] : []
      })
    const keep = !a.archived || held.has(a.id) || clients.some((c) => held.has(c.id) || c.projects.some((p) => held.has(p.id)))
    return keep ? [{ id: a.id, name: a.name, clients }] : []
  })

  return { members, tree }
}
