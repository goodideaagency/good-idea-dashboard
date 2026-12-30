// What the team's Agency page needs beyond the projects table: who runs the agency, and (for
// admins only) its billing and logins. It reads with the server key, so CALL IT ONLY after
// checking that the signed-in person may see this agency (team_visible_agencies).

import { createAdminClient } from '@/lib/supabase/admin'
import { calculateMrrCents } from '@/lib/mrr'
import { getAgencyCreditBalance } from '@/lib/credits'
import type { TeamProject } from '@/lib/team-projects'

export type Person = { id: string; name: string; role: 'admin' | 'account_manager' | 'ads_manager' }

export async function getAgencyPeople(agencyId: string, accountIds: string[], projects: TeamProject[]) {
  const db = createAdminClient()
  const [staffRes, grantRes] = await Promise.all([
    db.from('staff').select('user_id, display_name, role').eq('active', true).order('display_name'),
    db.from('staff_grants').select('staff_user_id, agency_id, account_id, project_id, level, created_at').order('created_at'),
  ])
  if (staffRes.error || grantRes.error) throw new Error('Could not load the team for this agency.')
  const staff: Person[] = (staffRes.data ?? []).map((s) => ({ id: s.user_id, name: s.display_name, role: s.role }))
  const byId = new Map(staff.map((s) => [s.id, s]))
  const grants = grantRes.data ?? []

  // The agency's account manager: whoever holds "manage" on the whole agency.
  const managers = grants
    .filter((g) => g.agency_id === agencyId && g.level === 'manage')
    .map((g) => byId.get(g.staff_user_id))
    .filter((s): s is Person => !!s && s.role !== 'ads_manager')
  const accountManager = managers.find((s) => s.role === 'account_manager') ?? managers[0] ?? null

  const projectIds = new Set(projects.map((p) => p.id))
  const ads = new Set<string>()
  for (const p of projects) for (const a of p.internal_assignees) if (byId.get(a.user_id)?.role === 'ads_manager') ads.add(a.user_id)
  for (const g of grants) {
    const here = g.agency_id === agencyId || (g.account_id && accountIds.includes(g.account_id)) || (g.project_id && projectIds.has(g.project_id))
    if (here && byId.get(g.staff_user_id)?.role === 'ads_manager') ads.add(g.staff_user_id)
  }

  return {
    accountManager,
    choices: staff.filter((s) => s.role !== 'ads_manager'),
    adsManagers: [...ads].map((id) => byId.get(id)!),
  }
}

export async function getAgencyBilling(agencyId: string) {
  const db = createAdminClient()
  const [agencyRes, subsRes, nextRes, memberRes, credits] = await Promise.all([
    db.from('agencies').select('stripe_customer_id').eq('id', agencyId).maybeSingle(),
    db.from('subscriptions').select('status, amount_cents, interval').eq('agency_id', agencyId),
    db.from('credit_grants').select('remaining, expires_at').eq('agency_id', agencyId).gt('remaining', 0).gt('expires_at', new Date().toISOString()).order('expires_at').limit(1),
    db.from('agency_users').select('user_id').eq('agency_id', agencyId),
    getAgencyCreditBalance(agencyId),
  ])

  const logins: { userId: string; email: string }[] = []
  for (const m of memberRes.data ?? []) {
    const { data } = await db.auth.admin.getUserById(m.user_id)
    if (data.user?.email) logins.push({ userId: m.user_id, email: data.user.email })
  }

  // Credits set to never expire are stored with a date far in the future.
  const next = nextRes.data?.[0]
  const nextExpiry = next && new Date(next.expires_at).getUTCFullYear() < 2090 ? { credits: next.remaining as number, on: next.expires_at as string } : null

  return {
    mrrCents: calculateMrrCents(subsRes.data ?? []),
    credits,
    nextExpiry,
    stripeCustomerId: (agencyRes.data?.stripe_customer_id as string | null) ?? null,
    logins,
  }
}
