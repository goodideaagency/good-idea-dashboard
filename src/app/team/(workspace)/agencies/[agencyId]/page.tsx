import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { WorkBoard, parseBoardQuery } from '@/components/work-board'

// One agency: its projects in the same table as Work, with a filter for one of its clients.
export default async function TeamAgencyPage({
  params,
  searchParams,
}: {
  params: Promise<{ agencyId: string }>
  searchParams: Promise<{ tab?: string; date?: string; group?: string; account?: string }>
}) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { agencyId } = await params
  const sp = await searchParams
  const adsRole = ctx.role === 'ads_manager'

  const [agencies, accounts, projects] = await Promise.all([
    listVisibleAgencies(),
    listVisibleAccounts(),
    listTeamProjects(),
  ])
  const agency = agencies.find((a) => a.id === agencyId)
  if (!agency) notFound()

  const myAccounts = accounts.filter((c) => c.agency_id === agencyId && !c.archived)
  const account = myAccounts.find((c) => c.id === sp.account) ?? null
  const items = projects.filter((p) => p.agency_id === agencyId && (!account || p.account_id === account.id))
  const q = parseBoardQuery(sp, adsRole)
  const base = `/team/agencies/${agencyId}`

  return (
    <div>
      <nav className="font-mono text-[12px] uppercase tracking-[.025em] text-gray-500">
        <Link href="/team/agencies" className="hover:text-gray-900">Agencies</Link>
        <span className="mx-2">/</span>
        {account ? (
          <>
            <Link href={base} className="hover:text-gray-900">{agency.name}</Link>
            <span className="mx-2">/</span>
            <span className="text-gray-900">{account.name}</span>
          </>
        ) : (
          <span className="text-gray-900">{agency.name}</span>
        )}
      </nav>
      <h1 className="mt-2 text-[28px] font-semibold tracking-tight text-gray-900">{account ? account.name : agency.name}</h1>
      <p className="mt-1 text-sm text-gray-500">
        {account ? agency.name : `${myAccounts.length} ${myAccounts.length === 1 ? 'client' : 'clients'}`}
      </p>

      {myAccounts.length > 0 && !account && (
        <div className="mt-4 flex flex-wrap gap-2">
          {myAccounts.map((c) => (
            <Link key={c.id} href={`${base}?account=${c.id}`} className="rounded px-3 py-1.5 text-sm text-gray-700 ring-1 ring-inset ring-[#e7e2d3] hover:ring-gray-400">
              {c.name}
            </Link>
          ))}
        </div>
      )}

      <WorkBoard
        items={items}
        today={todayInBusinessTime()}
        adsRole={adsRole}
        basePath={base}
        q={q}
        extraParams={account ? { account: account.id } : undefined}
        showAccountLink={false}
      />
    </div>
  )
}
