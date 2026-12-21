import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listTeamProjects } from '@/lib/team-data'
import { todayInBusinessTime } from '@/lib/team-projects'
import { WorkBoard, parseBoardQuery } from '@/components/work-board'

// Work: everything the signed-in team member is allowed to see, in one table. The database
// decides what they can see (team_project_list); this page only arranges it.
export default async function TeamWorkPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; date?: string; group?: string }>
}) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const sp = await searchParams
  const adsRole = ctx.role === 'ads_manager'
  const q = parseBoardQuery(sp, adsRole)
  const items = await listTeamProjects()

  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">Work</h1>
      <p className="mt-1 text-sm text-gray-500">
        {items.length} {items.length === 1 ? 'project' : 'projects'} you can see
      </p>
      <WorkBoard items={items} today={todayInBusinessTime()} adsRole={adsRole} basePath="/team" q={q} />
    </div>
  )
}
