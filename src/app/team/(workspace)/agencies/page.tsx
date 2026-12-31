import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { internalKey } from '@/lib/work-board'
import { openableScope } from '@/lib/team-scope'
import { getAgencyOverview } from '@/lib/team-admin'
import { AgenciesBoard } from '@/components/wb/agencies-board'

// Agencies: every agency this person can see. A Super Admin also gets the money and the totals.
export default async function TeamAgenciesPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')

  const [granted, grantedAccounts, projects, overview] = await Promise.all([
    listVisibleAgencies(),
    listVisibleAccounts(),
    listTeamProjects(),
    ctx.role === 'admin' ? getAgencyOverview() : null,
  ])
  const { agencies, accounts } = openableScope(granted, grantedAccounts, projects)

  const counts = (agencyId: string) => ({
    accounts: accounts.filter((c) => c.agency_id === agencyId && !c.archived).length,
    open: projects.filter((p) => p.agency_id === agencyId && !p.client_status_done && internalKey(p) !== 'complete').length,
  })
  const rows = overview
    ? overview.rows.map((r) => ({ id: r.id, name: r.name, activeSubscriptions: r.activeSubscriptions, mrrCents: r.mrrCents, ...counts(r.id) }))
    : agencies.filter((a) => !a.archived).map((a) => ({ id: a.id, name: a.name, ...counts(a.id) }))

  return <AgenciesBoard rows={rows} totals={overview?.totals ?? null} />
}
