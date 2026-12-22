import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { listProjectTasksForAgency, listIncompleteForms, type ProjectTask } from '@/lib/projects'
import { CompletedServicesAccordion } from '@/components/completed-services-accordion'
import { IncompleteFormsBand, OngoingTiles, ProjectBand } from '@/components/agency-ui'
import { todayInBusinessTime } from '@/lib/team-projects'

const SCOPING = new Set(['scoping'])
const QUEUE = new Set(['to do', 'queue'])
const IN_PROGRESS = new Set(['in progress'])
const REVIEWING = new Set(['reviewing', 'revising'])
const COMPLETE = new Set(['complete'])

export default async function ProjectsPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: membership } = await supabase
    .from('agency_users')
    .select('agency_id')
    .eq('user_id', user.id)
    .maybeSingle()

  const { tasks, failedAccountNames } = await listProjectTasksForAgency()
  const incompleteForms = membership?.agency_id
    ? await listIncompleteForms(membership.agency_id as string, tasks)
    : []
  const byName = (a: ProjectTask, b: ProjectTask) =>
    a.accountName.localeCompare(b.accountName) || a.name.localeCompare(b.name)

  const today = todayInBusinessTime()
  const scoping = tasks.filter((t) => SCOPING.has(t.status)).sort(byName)
  const queue = tasks.filter((t) => QUEUE.has(t.status)).sort(byName)
  const inProgress = tasks.filter((t) => IN_PROGRESS.has(t.status)).sort(byName)
  const reviewing = tasks.filter((t) => REVIEWING.has(t.status)).sort(byName)
  const ongoing = tasks.filter((t) => t.status === 'ongoing').sort(byName)
  const completed = tasks.filter((t) => COMPLETE.has(t.status)).sort(byName)

  const nothingYet =
    failedAccountNames.length === 0 &&
    scoping.length === 0 &&
    queue.length === 0 &&
    inProgress.length === 0 &&
    reviewing.length === 0 &&
    ongoing.length === 0 &&
    completed.length === 0

  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">Projects</h1>
      <p className="mt-1 text-sm text-gray-500">Every project task across your accounts.</p>

      {failedAccountNames.length > 0 && (
        <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          Couldn&apos;t load projects for {failedAccountNames.join(', ')} right now — try refreshing.
        </p>
      )}

      {nothingYet && (
        <div className="mt-6 rounded-md border border-dashed border-[#e7e2d3] bg-white p-8 text-center">
          <p className="text-sm text-gray-500">No projects connected yet.</p>
        </div>
      )}

      <IncompleteFormsBand rows={incompleteForms} today={today} />
      <ProjectBand title="Scoping" status="scoping" rows={scoping} today={today} />
      <ProjectBand title="Queue" status="queue" rows={queue} today={today} />
      <ProjectBand title="In Progress" status="in progress" rows={inProgress} today={today} />
      <ProjectBand title="Reviewing" status="reviewing" rows={reviewing} today={today} />
      <OngoingTiles rows={ongoing} />
      <CompletedServicesAccordion rows={completed} today={today} />
    </div>
  )
}
