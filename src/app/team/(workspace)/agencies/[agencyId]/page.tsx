import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listStatuses, listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { openableScope } from '@/lib/team-scope'
import { wakeDueWork } from '@/lib/wake'
import { getAgencyBilling, getAgencyPeople } from '@/lib/team-agency'
import { formatMoney } from '@/lib/mrr'
import { getAccountServices } from '@/lib/team-admin'
import { viewAsAgency } from '../actions'
import { archiveAgency } from '../../archived/actions'
import { setAgencyAccountManager } from '../../actions'
import { AgencyShell } from '@/components/wb/agency-header'
import { AccountSections, AgencySections } from '@/components/wb/agency-sections'
import { AccountList } from '@/components/wb/account-list'
import { getActivePlans } from '@/lib/team-plans'
import { Board } from '@/components/wb/board'

// One agency, built to the Agency page mockup.
export default async function TeamAgencyPage({
  params,
  searchParams,
}: {
  params: Promise<{ agencyId: string }>
  searchParams: Promise<{ account?: string }>
}) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const [{ agencyId }, sp] = await Promise.all([params, searchParams])
  const adsRole = ctx.role === 'ads_manager'
  const isAdminRole = ctx.role === 'admin'

  await wakeDueWork()
  const [granted, grantedAccounts, allProjects, client, internal] = await Promise.all([
    listVisibleAgencies(), listVisibleAccounts(), listTeamProjects(), listStatuses('client'), listStatuses('internal'),
  ])
  // Everything below is only loaded once the person is known to see this agency.
  const { agencies, accounts } = openableScope(granted, grantedAccounts, allProjects)
  const agency = agencies.find((a) => a.id === agencyId)
  if (!agency) notFound()

  const myAccounts = accounts.filter((c) => c.agency_id === agencyId && !c.archived)
  const account = myAccounts.find((c) => c.id === sp.account) ?? null
  const projects = allProjects.filter((p) => p.agency_id === agencyId)

  // On one account, a Super Admin sees its services; on the agency, its billing and logins.
  const [people, billing, services, plans] = await Promise.all([
    getAgencyPeople(agencyId, myAccounts.map((c) => c.id), projects),
    isAdminRole ? getAgencyBilling(agencyId) : null,
    isAdminRole && account ? getAccountServices(account.id) : null,
    account ? null : getActivePlans(myAccounts.map((c) => c.id), projects),
  ])

  const owners = new Map<string, string>()
  for (const p of projects) for (const a of p.internal_assignees) owners.set(a.user_id, a.name)

  return (
    <AgencyShell
      agency={{ id: agency.id, name: agency.name }}
      account={account?.name ?? null}
      accountCount={myAccounts.length}
      accountManager={people.accountManager}
      choices={isAdminRole ? people.choices : []}
      adsManagers={people.adsManagers}
      canAssign={isAdminRole}
      showAds={!adsRole}
      setManager={setAgencyAccountManager}
    >
      <Board
        items={projects}
        today={todayInBusinessTime()}
        adsRole={adsRole}
        variant="agency"
        accountId={account?.id ?? null}
        statuses={[...client, ...internal]}
        owners={[...owners].map(([id, name]) => ({ id, name }))}
      />
      {plans && myAccounts.length > 0 && (
        <AccountList agencyId={agency.id} accounts={myAccounts.map((c) => ({ id: c.id, name: c.name, plans: plans.get(c.id) ?? [] }))} />
      )}
      {account && services && (
        <AccountSections key={account.id} account={{ id: account.id, name: account.name }} services={services} />
      )}
      {billing && !account && (
        <AgencySections
          agencyId={agency.id}
          agencyName={agency.name}
          billing={{
            monthly: `${formatMoney(billing.mrrCents)}/mo`,
            credits: billing.credits,
            nextExpiry: billing.nextExpiry
              ? `${billing.nextExpiry.credits} credits on ${new Date(billing.nextExpiry.on).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' })}`
              : null,
            stripeCustomerId: billing.stripeCustomerId,
            creditPlans: billing.creditPlans,
            referral: billing.referral,
            affiliates: billing.affiliates,
            logins: billing.logins,
          }}
          accounts={myAccounts.map((c) => ({ id: c.id, name: c.name }))}
          archived={agency.archived}
          viewAs={viewAsAgency}
          archive={archiveAgency}
        />
      )}
    </AgencyShell>
  )
}
