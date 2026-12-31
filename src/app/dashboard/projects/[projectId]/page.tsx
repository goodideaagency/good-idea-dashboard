import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAgencyProject } from '@/lib/projects'
import { getProjectAnswers, listComments, listProjectFiles } from '@/lib/team-data'
import { serviceLabel } from '@/lib/team-projects'
import { Clamp } from '@/components/pp/clamp'
import { ConversationPanel } from '@/components/conversation-panel'
import { AttachmentTile } from '@/components/attachment-tile'
import { StatusPill } from '@/components/status-pill'
import { SubmitButton } from '@/components/submit-button'
import { reopenProject } from '../actions'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<{ error?: string; saved?: string }>
}) {
  const { projectId } = await params
  const { error, saved } = await searchParams
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // An old link (an email sent before the move from ClickUp) carries the old task id. Find the project
  // that came from it and go there. Row rules mean only this agency's own projects can match.
  if (!UUID.test(projectId)) {
    const { data: legacy } = await supabase
      .from('projects')
      .select('id')
      .eq('legacy_clickup_client_task_id', projectId)
      .maybeSingle()
    redirect(legacy ? `/dashboard/projects/${legacy.id}` : '/dashboard/projects')
  }

  // Not theirs, or it does not exist: the same "not found" either way.
  const project = await getAgencyProject(projectId)
  if (!project) notFound()

  const [comments, files, answers] = await Promise.all([listComments(projectId), listProjectFiles(projectId), getProjectAnswers(projectId)])
  const clientFiles = files.filter((f) => f.visibility === 'client')
  const isComplete = project.statusDone

  const caret = (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className="flex-none transition-transform group-open:rotate-90">
      <path d="M9 6l6 6-6 6" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
  const none = <span className="text-gray-400">None</span>
  const icon = (path: React.ReactNode) => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="flex-none text-gray-400" aria-hidden>
      {path}
    </svg>
  )
  const statusRows = [
    {
      label: 'Status',
      icon: icon(
        <>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
        </>
      ),
      value: <StatusPill status={project.statusLabel} color={project.statusColor} />,
    },
    {
      label: 'Owner',
      icon: icon(
        <>
          <circle cx="12" cy="8" r="3.6" />
          <path d="M5 20c.9-3.8 3.9-5.8 7-5.8s6.1 2 7 5.8" />
        </>
      ),
      value: project.assignees.length > 0 ? project.assignees.join(', ') : none,
    },
    {
      label: 'Due date',
      icon: icon(
        <>
          <rect x="4" y="5" width="16" height="15" rx="1" />
          <path d="M4 10h16M9 3v4M15 3v4" />
        </>
      ),
      value: project.dueDate ? fmtDate(project.dueDate) : none,
    },
  ]
  const metaRows = [
    ...(project.serviceKey ? [{ label: 'Service', value: serviceLabel(project.serviceKey) }] : []),
    ...(project.creditCost !== null ? [{ label: 'Credits', value: `${project.creditCost} ${project.creditCost === 1 ? 'credit' : 'credits'}` }] : []),
    ...(project.dateCreated ? [{ label: 'Added', value: fmtDate(project.dateCreated) }] : []),
  ]
  // Question beside answer; under it on a phone or in a narrow column.
  const row = 'grid grid-cols-[200px_minmax(0,1fr)] border-t border-[#f0ece0] py-3 text-sm max-md:grid-cols-1 max-md:gap-1 @max-[520px]:grid-cols-1 @max-[520px]:gap-1'

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">{project.name}</h1>
          <p className="mt-1 text-sm text-gray-500">{project.accountName}</p>
        </div>
        <Link
          href="/dashboard/projects"
          className="rounded border border-[#e7e2d3] bg-white px-3 py-1.5 text-sm text-gray-800 hover:border-gray-400"
        >
          Back to projects
        </Link>
      </div>

      {error && <p className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && !error && <p className="mt-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

      <div className="mt-6 grid grid-cols-1 items-start gap-8 lg:grid-cols-5">
        {/* Details: plain sections you can open and close, no boxes */}
        <div className="min-w-0 lg:col-span-3">
          <dl className="bg-[#fbf9f1] px-5 py-1 max-md:px-4">
            {statusRows.map((r) => (
              <div key={r.label} className="grid min-h-[52px] grid-cols-[180px_minmax(0,1fr)] items-center border-t border-[#f0ead9] text-sm first:border-t-0 max-md:grid-cols-[110px_minmax(0,1fr)]">
                <dt className="flex items-center gap-2.5 text-gray-500">
                  {r.icon}
                  {r.label}
                </dt>
                <dd className="text-gray-900">{r.value}</dd>
              </div>
            ))}
          </dl>

          <details open className="group mt-5 border-t border-[#ece7d8] pt-3">
            <summary className="sticky top-[61px] z-10 -my-1 flex cursor-pointer list-none items-center gap-2 bg-white py-3 lg:top-[var(--banner,0px)] [&::-webkit-details-marker]:hidden">
              {caret}
              <span className="text-base font-semibold text-gray-900">Project details</span>
            </summary>
            <div className="@container">
              <Clamp rows="[data-row]" noun="field" look="plain">
                <dl>
                  {answers.map((r, i) => (
                    <div key={i} data-row className={row}>
                      <dt className="pr-4 text-gray-500">{r.q}</dt>
                      <dd className="whitespace-pre-line text-gray-900 [overflow-wrap:anywhere]">{r.a}</dd>
                    </div>
                  ))}
                  <div className={answers.length > 0 ? 'border-t border-[#ece7d8] [&>div:first-child]:border-t-0' : ''}>
                    {metaRows.map((r) => (
                      <div key={r.label} data-row className={row}>
                        <dt className="text-gray-500">{r.label}</dt>
                        <dd className="text-gray-900">{r.value}</dd>
                      </div>
                    ))}
                  </div>
                </dl>
              </Clamp>
            </div>
          </details>

          {clientFiles.length > 0 && (
            <details open className="group mt-6">
              <summary className="sticky top-[61px] z-10 -my-1 flex cursor-pointer list-none items-center gap-2 bg-white py-3 lg:top-[var(--banner,0px)] [&::-webkit-details-marker]:hidden">
                {caret}
                <span className="text-base font-semibold text-gray-900">Files</span>
                <span className="text-sm text-gray-500">{clientFiles.length}</span>
              </summary>
              <div className="flex flex-wrap gap-4 border-t border-[#f0ece0] pt-3">
                {clientFiles.map((f) => (
                  <AttachmentTile key={f.id} fileId={f.id} name={f.file_name} size={f.size_bytes} />
                ))}
              </div>
            </details>
          )}
        </div>

        {/* Comments: one pane the full height of the screen, writing box pinned at the bottom */}
        <div className="flex flex-col lg:sticky lg:top-6 lg:col-span-2 lg:h-[calc(100vh-13rem)] lg:border-l lg:border-[#f0ece0] lg:pl-8">
          <p className="text-base font-semibold text-gray-900">Comments</p>
          <ConversationPanel
            projectId={projectId}
            kind="comment"
            items={comments}
            files={files}
            history={{}}
            isAdmin={false}
            canPost={!isComplete}
            area="agency"
            fill
            readOnlyNote="This project is marked complete, so comments are closed. Reopen it if the team needs to pick it back up."
          />

          {isComplete && (
            <form action={reopenProject} className="mt-4 shrink-0 border-t border-[#f0ece0] pt-3">
              <input type="hidden" name="project_id" value={projectId} />
              <SubmitButton
                pendingText="Reopening…"
                className="rounded border border-[#e7e2d3] bg-white px-4 py-1.5 text-sm text-gray-800 hover:border-gray-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Reopen service
              </SubmitButton>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
