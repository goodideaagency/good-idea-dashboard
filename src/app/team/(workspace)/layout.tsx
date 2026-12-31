import { redirect } from 'next/navigation'
import { getTeamContext, ROLE_LABEL } from '@/lib/team-auth'
import { TeamSidebar } from '@/components/team-sidebar'
import { TeamMain } from '@/components/team-main'
import { listTeamProjects, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { listArchivedIds } from '@/lib/team-archive'
import { openableScope, withoutArchived } from '@/lib/team-scope'
import { unreadTeamNotifications } from '@/lib/team-notifications'
import { countPendingIntake } from '@/lib/team-admin'
import { getActivePlans } from '@/lib/team-plans'
import { loadPhotos } from '@/lib/photos'
import { PhotoProvider } from '@/components/avatar'
import { teamSignout } from '../login/actions'

// Everything under /team (except the login page) needs a signed-in, active team member.
export default async function TeamWorkspaceLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')

  // The Agencies tree in the side menu: only agencies and clients this person may see.
  const [granted, grantedAccounts, projects, archived] = await Promise.all([
    listVisibleAgencies(), listVisibleAccounts(), listTeamProjects(), listArchivedIds(),
  ])
  const { agencies, accounts } = openableScope(granted, grantedAccounts, withoutArchived(projects, archived))
  const plans = await getActivePlans(accounts.map((c) => c.id), projects)
  const unread = await unreadTeamNotifications(ctx.userId, new Set(withoutArchived(projects, archived).map((p) => p.id)))
  const photos = await loadPhotos({ userId: ctx.userId, team: true })
  const pendingIntake = ctx.role === 'admin' ? await countPendingIntake() : 0
  const tree = agencies
    .filter((a) => !a.archived)
    .map((a) => ({
      id: a.id,
      name: a.name,
      // Only the accounts being managed; the agency page lists all of them.
      accounts: accounts.filter((c) => c.agency_id === a.id && !c.archived && plans.has(c.id)).map((c) => ({ id: c.id, name: c.name })),
    }))

  return (
    <PhotoProvider photos={photos.map}>
    <div className="min-h-screen lg:flex">
      <TeamSidebar name={ctx.displayName} roleLabel={ROLE_LABEL[ctx.role]} role={ctx.role} agencies={tree} unread={unread} pendingIntake={pendingIntake} signout={teamSignout} photo={photos.mine} />
      <TeamMain>{children}</TeamMain>
    </div>
    </PhotoProvider>
  )
}
