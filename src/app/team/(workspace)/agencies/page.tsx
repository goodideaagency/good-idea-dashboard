import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { internalKey } from '@/lib/work-board'
import { openableScope } from '@/lib/team-scope'

// Agencies: every agency this person can see, with how much open work each has.
export default async function TeamAgenciesPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')

  const [granted, grantedAccounts, projects] = await Promise.all([
    listVisibleAgencies(),
    listVisibleAccounts(),
    listTeamProjects(),
  ])
  const { agencies, accounts } = openableScope(granted, grantedAccounts, projects)

  const rows = agencies.map((a) => {
    const mine = projects.filter((p) => p.agency_id === a.id)
    return {
      agency: a,
      clients: accounts.filter((c) => c.agency_id === a.id && !c.archived).length,
      open: mine.filter((p) => !p.client_status_done && internalKey(p) !== 'complete').length,
      total: mine.length,
    }
  })

  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">Agencies</h1>
      <p className="mt-1 text-sm text-gray-500">Only the agencies you have been given access to.</p>

      {rows.length === 0 ? (
        <p className="mt-10 text-sm text-gray-500">You do not have access to any agencies yet. An admin can give you access.</p>
      ) : (
        <div className="mt-6">
          <div className="grid grid-cols-[minmax(0,2fr)_120px_140px_120px] gap-4 px-4 py-2 font-mono text-[11px] uppercase tracking-[.025em] text-gray-500">
            <span>Agency</span><span>Clients</span><span>Open projects</span><span>All projects</span>
          </div>
          <ul>
            {rows.map(({ agency, clients, open, total }) => (
              <li
                key={agency.id}
                className="relative grid min-h-14 grid-cols-[minmax(0,2fr)_120px_140px_120px] items-center gap-4 rounded-md border-t border-[#f0ece0] px-4 text-sm hover:bg-[#fcfaf6] hover:ring-1 hover:ring-inset hover:ring-[#e7e2d3]"
              >
                <Link href={`/team/agencies/${agency.id}`} className="py-3 font-medium text-gray-900 after:absolute after:inset-0">
                  {agency.name}
                  {agency.archived && <span className="ml-2 text-xs font-normal text-gray-500">(archived)</span>}
                </Link>
                <span>{clients}</span>
                <span>{open}</span>
                <span>{total}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
