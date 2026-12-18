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

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">{project.name}</h1>
          <p className="mt-1 text-sm text-gray-500">{project.accountName}</p>
        </div>
        <Link
          href="/dashboard/projects"
          className="text-sm text-gray-700 hover:text-gray-900 font-mono uppercase tracking-wide"
        >
          Back to projects
        </Link>
      </div>

      {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && !error && <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

      <div className="mt-8 grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
        {/* Details */}
        <div className="bg-white p-5 ring-1 ring-[#ece7d8] lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium text-gray-900">{project.name}</p>
            <StatusPill status={project.statusLabel} color={project.statusColor} />
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-500">
            {project.assignees.length > 0 && (
              <span>
                Owner: {project.assignees.join(', ')}
                {project.assigneeTitle ? ` (${project.assigneeTitle})` : ''}
              </span>
            )}
            {project.dueDate && <span>Due {fmtDate(project.dueDate)}</span>}
            {project.dateCreated && <span>Added {fmtDate(project.dateCreated)}</span>}
            {project.creditCost !== null && <span className="font-medium text-gray-900">{project.creditCost} credits</span>}
          </div>

          {clientFiles.length > 0 && (
            <div className="mt-4 border-t border-[#f0ecdf] pt-3">
              <p className="text-xs font-mono uppercase tracking-wide text-gray-400">Files</p>
              <div className="mt-2 flex flex-wrap gap-3">
                {clientFiles.map((f) => (
                  <FileLink key={f.id} fileId={f.id} name={f.file_name} size={f.size_bytes} />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Comments */}
        <div className="bg-white p-5 ring-1 ring-[#ece7d8] lg:sticky lg:top-6 lg:col-span-2 lg:self-start">
          <p className="text-xs font-mono uppercase tracking-wide text-gray-400">Comments</p>
          <ConversationPanel
            projectId={projectId}
            kind="comment"
            items={comments}
            files={files}
            history={{}}
            isAdmin={false}
            canPost={!isComplete}
            area="agency"
            readOnlyNote="This project is marked complete, so comments are closed. Reopen it if the team needs to pick it back up."
          />

          {isComplete && (
            <form action={reopenProject} className="mt-4 border-t border-[#f0ecdf] pt-3">
              <input type="hidden" name="project_id" value={projectId} />
              <SubmitButton
                pendingText="Reopening…"
                className="border border-[#e7e2d3] px-4 py-1.5 text-sm text-gray-700 hover:bg-[#f6f1e4] font-mono uppercase tracking-wide disabled:cursor-not-allowed disabled:opacity-60"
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
