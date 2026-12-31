import { PageFrame } from '@/components/page-frame'
import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listStatuses, listTeamProjects } from '@/lib/team-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { listArchivedIds } from '@/lib/team-archive'
import { withoutArchived } from '@/lib/team-scope'
import { Board } from '@/components/wb/board'
import { wakeDueWork } from '@/lib/wake'

// Work: everything the signed-in team member is allowed to see, in one table. The database
// decides what they can see (team_project_list); the page only arranges it.
export default async function TeamWorkPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const adsRole = ctx.role === 'ads_manager'
  await wakeDueWork()
  const [projects, client, internal, archived] = await Promise.all([listTeamProjects(), listStatuses('client'), listStatuses('internal'), listArchivedIds()])
  const items = withoutArchived(projects, archived)

  return (
    <PageFrame title="Work">
      <div className="wb wb-work">
        <Board items={items} today={todayInBusinessTime()} adsRole={adsRole} variant="work" statuses={[...client, ...internal]} />
      </div>
    </PageFrame>
  )
}
