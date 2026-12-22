import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAgencyProject } from '@/lib/projects'
import { listComments, listProjectFiles } from '@/lib/team-data'
import { ConversationPanel } from '@/components/conversation-panel'
import { FileLink } from '@/components/file-link'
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

  const [comments, files] = await Promise.all([listComments(projectId), listProjectFiles(projectId)])
  const clientFiles = files.filter((f) => f.visibility === 'client')
  const isComplete = project.statusDone

  const caret = (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className="flex-none transition-transform group-open:rotate-90">
      <path d="M9 6l6 6-6 6" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
  const detailRows: { label: string; value: React.ReactNode }[] = [
    { label: 'Status', value: <StatusPill status={project.statusLabel} color={project.statusColor} /> },
    ...(project.assignees.length > 0
      ? [{ label: 'Owner', value: `${project.assignees.join(', ')}${project.assigneeTitle ? ` (${project.assigneeTitle})` : ''}` }]
      : []),
    ...(project.dueDate ? [{ label: 'Due', value: fmtDate(project.dueDate) }] : []),
    ...(project.dateCreated ? [{ label: 'Added', value: fmtDate(project.dateCreated) }] : []),
    ...(project.creditCost !== null ? [{ label: 'Credits', value: `${project.creditCost} credits` }] : []),
  ]

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <nav className="font-mono text-[12px] uppercase tracking-[.025em] text-gray-500">
            <Link href="/dashboard/projects" className="hover:text-gray-900">Projects</Link>
            <span className="mx-2">/</span>
            <span>{project.accountName}</span>
          </nav>
          <h1 className="mt-2 text-[28px] font-semibold tracking-tight text-gray-900">{project.name}</h1>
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
        <div className="lg:col-span-3">
          <details open className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
              {caret}
              <span className="text-base font-semibold text-gray-900">Project details</span>
            </summary>
            <dl>
              {detailRows.map((r) => (
                <div key={r.label} className="grid grid-cols-[140px_1fr] items-center gap-4 border-t border-[#f0ece0] py-3 text-sm">
                  <dt className="font-mono text-[11px] uppercase tracking-[.025em] text-gray-500">{r.label}</dt>
                  <dd className="text-gray-900">{r.value}</dd>
                </div>
              ))}
            </dl>
          </details>

          {clientFiles.length > 0 && (
            <details className="group mt-6">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
                {caret}
                <span className="text-base font-semibold text-gray-900">Files</span>
                <span className="text-sm text-gray-500">{clientFiles.length}</span>
              </summary>
              <div className="flex flex-wrap gap-3 border-t border-[#f0ece0] pt-3">
                {clientFiles.map((f) => (
                  <FileLink key={f.id} fileId={f.id} name={f.file_name} size={f.size_bytes} />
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
