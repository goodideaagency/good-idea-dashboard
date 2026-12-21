import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import {
  getHistory,
  getTeamProject,
  listComments,
  listNotes,
  listProjectFiles,
  listStaffDirectory,
  listStatuses,
  type HistoryEntry,
} from '@/lib/team-data'
import { ConversationPanel } from '@/components/conversation-panel'
import { WorkPanel } from '@/components/work-panel'
import {
  formatDateTime,
  formatDueDate,
  isOverdue,
  pillClass,
  serviceLabel,
  todayInBusinessTime,
} from '@/lib/team-projects'
import { AutoSubmitCheckbox, AutoSubmitDate, AutoSubmitSelect } from '@/components/auto-submit'
import {
  addInternalAssignee,
  removeInternalAssignee,
  setClientAssignee,
  setClientDueDate,
  setClientStatus,
  setCommentsAsAssignee,
  setInternalDueDate,
  setInternalStatus,
  setSyncStatus,
  setTitle,
} from '../../actions'

const fieldCls =
  'mt-1 w-full border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50 disabled:text-gray-500'
const labelCls = 'block text-xs font-medium uppercase tracking-wide text-gray-500 font-mono'
const smallBtn =
  'border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-[#f6f1e4]'

export default async function TeamProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<{ error?: string; saved?: string }>
}) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { projectId } = await params
  const { error, saved } = await searchParams

  // Not a real id, or not a project this person may see: the same "not found" either way.
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound()
  const project = await getTeamProject(projectId)
  if (!project) notFound()

  const [clientStatuses, internalStatuses, staff, comments, notes, files] = await Promise.all([
    listStatuses('client'),
    listStatuses('internal'),
    listStaffDirectory(),
    listComments(projectId),
    listNotes(projectId),
    listProjectFiles(projectId),
  ])

  // Edit history, only for the items that were edited (staff only; the database refuses anyone else).
  const history: Record<string, HistoryEntry[]> = {}
  await Promise.all([
    ...comments.filter((c) => (c.edit_count ?? 0) > 0).map(async (c) => (history[c.id] = await getHistory('comment', c.id))),
    ...notes.filter((n) => (n.edit_count ?? 0) > 0).map(async (n) => (history[n.id] = await getHistory('note', n.id))),
  ])

  const today = todayInBusinessTime()
  const canEditClient = ctx.can('edit_client_status')
  const canManage = ctx.can('assign_and_set_due')
  const canEditInternal = ctx.can('edit_internal_work')
  const canToggleComments = ctx.role === 'admin' || ctx.role === 'account_manager'
  const showInternal = project.internal_status_id !== null
  const clientOverdue = !project.client_status_done && isOverdue(project.client_due_date, today)
  const internalOverdue = isOverdue(project.internal_due_date, today) && project.internal_status_key !== 'complete'
  const assignedIds = new Set(project.internal_assignees.map((a) => a.user_id))
  const addable = staff.filter((s) => !assignedIds.has(s.user_id))

  return (
    <div>
      <p className="text-sm text-gray-500">
        <Link href="/team" className="underline underline-offset-2">
          Work
        </Link>
        {' / '}
        <Link href={`/team/agencies/${project.agency_id}`} className="underline underline-offset-2">
          {project.agency_name}
        </Link>
        {' / '}
        <Link href={`/team/agencies/${project.agency_id}?account=${project.account_id}`} className="underline underline-offset-2">
          {project.account_name}
        </Link>
      </p>

      <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl">{project.title}</h1>
          {project.service_key && <p className="mt-1 text-sm text-gray-500">{serviceLabel(project.service_key)}</p>}
          {project.requested_by_name && (
            <p className="mt-1 text-sm text-gray-500">
              Requested by <span className="font-medium text-gray-800">{project.requested_by_name}</span>
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-block rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide ${pillClass(project.client_status_color)}`}>
            {project.client_status_label}
          </span>
          {showInternal && (
            <span className={`inline-block rounded-full px-3 py-1 font-mono text-xs uppercase tracking-wide ${pillClass(project.internal_status_color)}`}>
              Internal: {project.internal_status_label}
            </span>
          )}
        </div>
      </div>

      {error && <p className="mt-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && !error && <p className="mt-4 bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

      {canManage && (
        <form action={setTitle} className="mt-4 flex max-w-xl items-end gap-2">
          <input type="hidden" name="project_id" value={project.id} />
          <label className="block flex-1 text-xs font-medium text-gray-500">
            Rename
            <input name="title" defaultValue={project.title} maxLength={200} className={fieldCls} />
          </label>
          <button type="submit" className={smallBtn}>
            Save
          </button>
        </form>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        {/* ---------------- Client-facing side ---------------- */}
        <section className="border border-[#e7e2d3] bg-white p-5">
          <h2 className="text-base">Client-facing</h2>
          <p className="mt-1 text-xs text-gray-500">What the agency sees on this project.</p>

          <div className="mt-5 space-y-5">
            <form action={setClientStatus}>
              <input type="hidden" name="project_id" value={project.id} />
              <label className={labelCls}>
                Status
                <AutoSubmitSelect
                  name="status_id"
                  defaultValue={project.client_status_id}
                  disabled={!canEditClient}
                  className={fieldCls}
                >
                  {clientStatuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </AutoSubmitSelect>
              </label>
              <noscript>
                <button type="submit" className={`${smallBtn} mt-2`}>
                  Save status
                </button>
              </noscript>
            </form>

            <form action={setClientDueDate}>
              <input type="hidden" name="project_id" value={project.id} />
              <label className={labelCls}>
                Due date{' '}
                {project.client_due_date && (
                  <span className={`ml-1 normal-case tracking-normal ${clientOverdue ? 'font-semibold text-red-700' : 'text-gray-500'}`}>
                    {formatDueDate(project.client_due_date, today)}
                    {clientOverdue ? ' (overdue)' : ''}
                  </span>
                )}
                <AutoSubmitDate
                  name="due"
                  defaultValue={project.client_due_date}
                  disabled={!canEditClient}
                  className={fieldCls}
                />
              </label>
              <p className="mt-1 text-xs text-gray-500">Leave empty for ongoing work with no due date.</p>
              <noscript>
                <button type="submit" className={`${smallBtn} mt-2`}>
                  Save due date
                </button>
              </noscript>
            </form>

            <form action={setClientAssignee}>
              <input type="hidden" name="project_id" value={project.id} />
              <label className={labelCls}>
                Person the agency sees
                <AutoSubmitSelect
                  name="assignee_id"
                  defaultValue={project.client_assignee ?? ''}
                  disabled={!canManage}
                  className={fieldCls}
                >
                  <option value="">Nobody yet</option>
                  {staff.map((s) => (
                    <option key={s.user_id} value={s.user_id}>
                      {s.display_name}
                    </option>
                  ))}
                </AutoSubmitSelect>
              </label>
              <noscript>
                <button type="submit" className={`${smallBtn} mt-2`}>
                  Save person
                </button>
              </noscript>
            </form>

            <div>
              <p className={labelCls}>Comments show</p>
              <p className="mt-1 text-sm text-gray-700">
                {project.comments_as_assignee
                  ? 'Every client comment appears under the assigned person’s name, whoever wrote it.'
                  : 'Each client comment appears under the name of whoever wrote it.'}
              </p>
              {canToggleComments && (
                <form action={setCommentsAsAssignee} className="mt-2">
                  <input type="hidden" name="project_id" value={project.id} />
                  <input type="hidden" name="on" value={project.comments_as_assignee ? 'false' : 'true'} />
                  <button type="submit" className={smallBtn}>
                    {project.comments_as_assignee ? 'Show who wrote each comment' : 'Show the assigned person on every comment'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>

        {/* ---------------- Internal side ---------------- */}
        <section className="border border-dashed border-gray-400 bg-[#fbf9f1] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base">Internal</h2>
            <span className="font-mono text-[10px] uppercase tracking-wide text-gray-500">Team only. Agencies never see this.</span>
          </div>

          {!showInternal ? (
            <p className="mt-4 text-sm text-gray-600">Your role cannot see the internal side of projects.</p>
          ) : (
            <div className="mt-5 space-y-5">
              <form action={setInternalStatus}>
                <input type="hidden" name="project_id" value={project.id} />
                <label className={labelCls}>
                  Status
                  <AutoSubmitSelect
                    name="status_id"
                    defaultValue={project.internal_status_id ?? undefined}
                    disabled={!canEditInternal}
                    className={fieldCls}
                  >
                    {internalStatuses.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </AutoSubmitSelect>
                </label>
                <noscript>
                  <button type="submit" className={`${smallBtn} mt-2`}>
                    Save status
                  </button>
                </noscript>
              </form>

              {ctx.role !== 'ads_manager' && (
                <form action={setSyncStatus} className="-mt-2">
                  <input type="hidden" name="project_id" value={project.id} />
                  <AutoSubmitCheckbox
                    name="sync"
                    defaultChecked={project.internal_sync_status}
                    disabled={!canManage}
                    label="Sync status"
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    When on, changing the internal status also moves the client status. An Ongoing service stays Ongoing.
                  </p>
                </form>
              )}

              <form action={setInternalDueDate}>
                <input type="hidden" name="project_id" value={project.id} />
                <label className={labelCls}>
                  Due date{' '}
                  {project.internal_due_date && (
                    <span className={`ml-1 normal-case tracking-normal ${internalOverdue ? 'font-semibold text-red-700' : 'text-gray-500'}`}>
                      {formatDueDate(project.internal_due_date, today)}
                      {internalOverdue ? ' (overdue)' : ''}
                    </span>
                  )}
                  <AutoSubmitDate
                    name="due"
                    defaultValue={project.internal_due_date}
                    disabled={!canManage}
                    className={fieldCls}
                  />
                </label>
                <noscript>
                  <button type="submit" className={`${smallBtn} mt-2`}>
                    Save due date
                  </button>
                </noscript>
              </form>

              <WorkPanel
                target={{ projectId: project.id }}
                dueDate={project.internal_due_date}
                today={today}
                canWork={canEditInternal}
                isAdmin={ctx.can('manage_forms_and_recurrence')}
              />

              <div>
                <p className={labelCls}>Doing the work</p>
                {project.internal_assignees.length === 0 ? (
                  <p className="mt-1 text-sm text-gray-500">Nobody assigned yet.</p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {project.internal_assignees.map((a) => (
                      <li key={a.user_id} className="flex items-center justify-between gap-2 text-sm">
                        <span>
                          {a.name}{' '}
                          <span className="font-mono text-[10px] uppercase tracking-wide text-gray-500">
                            {a.role.replace('_', ' ')}
                          </span>
                        </span>
                        {canManage && (
                          <form action={removeInternalAssignee}>
                            <input type="hidden" name="project_id" value={project.id} />
                            <input type="hidden" name="staff_id" value={a.user_id} />
                            <button type="submit" className="text-xs text-gray-600 underline underline-offset-2 hover:text-gray-900">
                              Remove
                            </button>
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {canManage && addable.length > 0 && (
                  <form action={addInternalAssignee} className="mt-3 flex items-end gap-2">
                    <input type="hidden" name="project_id" value={project.id} />
                    <select name="staff_id" defaultValue="" required className={fieldCls}>
                      <option value="" disabled>
                        Add someone…
                      </option>
                      {addable.map((s) => (
                        <option key={s.user_id} value={s.user_id}>
                          {s.display_name}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className={smallBtn}>
                      Add
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="border border-[#e7e2d3] bg-white p-5">
          <h2 className="text-base">Client comments</h2>
          <p className="mt-1 text-xs text-gray-500">
            The agency sees these and can reply.
            {project.comments_as_assignee && project.client_assignee_name
              ? ` Right now every comment from the team is shown to the agency as ${project.client_assignee_name}.`
              : ''}
          </p>
          <ConversationPanel
            projectId={project.id}
            kind="comment"
            items={comments}
            files={files.filter((f) => f.visibility === 'client')}
            history={history}
            isAdmin={ctx.role === 'admin'}
            canPost={ctx.can('post_client_comment')}
          />
        </section>

        {showInternal && (
          <section className="border border-dashed border-gray-400 bg-[#fbf9f1] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base">Internal notes</h2>
              <span className="font-mono text-[10px] uppercase tracking-wide text-gray-500">Team only</span>
            </div>
            <p className="mt-1 text-xs text-gray-500">Working notes and files the agency never sees.</p>
            <ConversationPanel
              projectId={project.id}
              kind="note"
              items={notes}
              files={files.filter((f) => f.visibility === 'internal')}
              history={history}
              isAdmin={ctx.role === 'admin'}
              canPost={ctx.can('edit_internal_work')}
            />
          </section>
        )}
      </div>

      <p className="mt-8 text-xs text-gray-500">
        Created {formatDateTime(project.created_at)} · Last changed {formatDateTime(project.updated_at)}
        {project.closed_at ? ` · Closed ${formatDateTime(project.closed_at)}` : ''}
      </p>
    </div>
  )
}
