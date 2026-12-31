import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAgencyProject } from '@/lib/projects'
import { getProjectAnswers, listComments, listProjectFiles } from '@/lib/team-data'
import { serviceLabel } from '@/lib/team-projects'
import { Clamp } from '@/components/pp/clamp'
import { ConversationPanel } from '@/components/conversation-panel'
import { PageFrame } from '@/components/page-frame'
import { Avatar } from '@/components/team-ui'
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
  const headerFields = [
    {
      label: 'Owner',
      value:
        project.assignees.length > 0 ? (
          <>
            <Avatar name={project.assignees[0]} size={28} />
            {project.assignees.join(', ')}
          </>
        ) : (
          none
        ),
    },
    { label: 'Status', value: <StatusPill status={project.statusLabel} color={project.statusColor} /> },
    { label: 'Due date', value: project.dueDate ? fmtDate(project.dueDate) : none },
  ]
  const metaRows = [
    ...(project.serviceKey ? [{ label: 'Service', value: serviceLabel(project.serviceKey) }] : []),
    ...(project.creditCost !== null ? [{ label: 'Credits', value: `${project.creditCost} ${project.creditCost === 1 ? 'credit' : 'credits'}` }] : []),
    ...(project.dateCreated ? [{ label: 'Added', value: fmtDate(project.dateCreated) }] : []),
  ]
  // Question beside answer; under it on a phone or in a narrow column.
  const row = 'grid grid-cols-[200px_minmax(0,1fr)] border-t border-[#f0ece0] py-3 text-sm max-md:grid-cols-1 max-md:gap-1 @max-[520px]:grid-cols-1 @max-[520px]:gap-1'

  const commentPane = (
    <>
      <div className="flex min-h-[52px] flex-none items-center border-b border-[#ece7d8] px-6">
        <p className="font-mono text-xs uppercase tracking-[.025em] text-gray-400">Comments</p>
      </div>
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
        <form action={reopenProject} className="flex-none border-t border-[#ece7d8] px-6 py-3">
          <input type="hidden" name="project_id" value={projectId} />
          <SubmitButton
            pendingText="Reopening…"
            className="rounded border border-[#e7e2d3] bg-white px-4 py-1.5 text-sm text-gray-800 hover:border-gray-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Reopen service
          </SubmitButton>
        </form>
      )}
    </>
  )

  return (
    <PageFrame
      title={project.name}
      crumbs={[
        { label: 'Projects', href: '/dashboard/projects' },
        { label: project.accountName, href: `/dashboard/clients/${project.accountId}` },
      ]}
      fields={headerFields}
      side={commentPane}
    >
      {error && <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && !error && <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

          <details open className="group">
            <summary className="sticky top-[calc(var(--pg-top)+var(--pg-hh))] z-10 -my-1 flex cursor-pointer list-none items-center gap-2 bg-white py-3 [&::-webkit-details-marker]:hidden">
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
              <summary className="sticky top-[calc(var(--pg-top)+var(--pg-hh))] z-10 -my-1 flex cursor-pointer list-none items-center gap-2 bg-white py-3 [&::-webkit-details-marker]:hidden">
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
    </PageFrame>
  )
}
