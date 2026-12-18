import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'

export default async function TeamAgenciesPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')

  const [agencies, accounts, projects] = await Promise.all([
    listVisibleAgencies(),
    listVisibleAccounts(),
    listTeamProjects(),
  ])

  const rows = agencies.map((a) => {
    const mine = projects.filter((p) => p.agency_id === a.id)
    return {
      agency: a,
      clients: accounts.filter((c) => c.agency_id === a.id && !c.archived).length,
      open: mine.filter((p) => !p.client_status_done).length,
      total: mine.length,
    }
  })

  return (
    <div>
      <h1 className="text-2xl">Agencies</h1>
      <p className="mt-1 text-sm text-gray-500">
        Only the agencies you have been given access to. Click one to see all of its projects by status.
      </p>

      {rows.length === 0 ? (
        <p className="mt-10 text-sm text-gray-500">
          You do not have access to any agencies yet. An admin can give you access.
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto border border-[#ece7d8]">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="bg-[#f9f6ec] font-mono text-[11px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-3 py-2 font-medium">Agency</th>
                <th className="px-3 py-2 font-medium">Clients</th>
                <th className="px-3 py-2 font-medium">Open projects</th>
                <th className="px-3 py-2 font-medium">All projects</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ agency, clients, open, total }) => (
                <tr key={agency.id} className="border-t border-[#ece7d8] hover:bg-[#fbf9f1]">
                  <td className="px-3 py-3">
                    <Link
                      href={`/team?agency=${agency.id}`}
                      className="font-medium text-gray-900 underline-offset-2 hover:underline"
                    >
                      {agency.name}
                    </Link>
                    {agency.archived && <span className="ml-2 text-xs text-gray-500">(archived)</span>}
                  </td>
                  <td className="px-3 py-3">{clients}</td>
                  <td className="px-3 py-3">{open}</td>
                  <td className="px-3 py-3">{total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
