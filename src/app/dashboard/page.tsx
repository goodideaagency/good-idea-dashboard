import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { listProjectTasksForAgency, listIncompleteForms } from '@/lib/projects'
import { IncompleteFormsBand, OngoingTiles, ProjectBand } from '@/components/agency-ui'
import { todayInBusinessTime } from '@/lib/team-projects'

const IN_PROGRESS = new Set(['in progress'])
const REVIEWING = new Set(['reviewing', 'revising'])
const UPCOMING = new Set(['scoping', 'to do', 'queue'])

export default async function DashboardPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: membership } = await supabase
    .from('agency_users')
    .select('agency_id, agencies(name)')
    .eq('user_id', user.id)
    .maybeSingle()

  const agencyName =
    (membership?.agencies as { name?: string } | null)?.name ?? 'your agency'

  const { tasks, failedAccountNames } = await listProjectTasksForAgency()
  const incompleteForms = membership?.agency_id
    ? await listIncompleteForms(membership.agency_id as string, tasks)
    : []
  const ongoing = tasks.filter((t) => t.status === 'ongoing')
  const inProgress = tasks.filter((t) => IN_PROGRESS.has(t.status))
  const reviewing = tasks.filter((t) => REVIEWING.has(t.status))
  const upcoming = tasks.filter((t) => UPCOMING.has(t.status))

  const today = todayInBusinessTime()

  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">Welcome back, {agencyName}!</h1>

      {failedAccountNames.length > 0 && (
        <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          Couldn&apos;t load projects for {failedAccountNames.join(', ')} right now — try refreshing.
        </p>
      )}

      <IncompleteFormsBand rows={incompleteForms} today={today} />
      {ongoing.length === 0 ? (
        <p className="mt-8 text-sm text-gray-500">No ongoing services yet.</p>
      ) : (
        <OngoingTiles rows={ongoing} columns="lg:grid-cols-4" />
      )}
      <ProjectBand title="In Progress" status="in progress" rows={inProgress} today={today} />
      <ProjectBand title="Ready to review" status="reviewing" rows={reviewing} today={today} />
      <ProjectBand title="Upcoming" status="queue" rows={upcoming} today={today} />
    </div>
  )
}
