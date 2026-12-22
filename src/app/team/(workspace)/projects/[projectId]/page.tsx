import Link from 'next/link'
import type { ReactNode } from 'react'
import { notFound, redirect } from 'next/navigation'
import { getTeamContext, ROLE_LABEL } from '@/lib/team-auth'
import {
  getHistory,
  getRecurrence,
  getTeamProject,
  listChecklist,
  listComments,
  listCycles,
  listInternalTasks,
  listNotes,
  listProjectFiles,
  listStaffDirectory,
  listStatuses,
  listChecklist as listTaskChecklist,
  type HistoryEntry,
} from '@/lib/team-data'
import { ConversationPanel } from '@/components/conversation-panel'
import { FileLink } from '@/components/file-link'
import { ChecklistBody, RepeatEditor } from '@/components/project-work'
import { PersonSelect, PillSelect, Section } from '@/components/pill-select'
import { JumpChip, ProjectShell } from '@/components/project-shell'
import { Avatar, StatusPill } from '@/components/team-ui'
import { AutoSubmitCheckbox, AutoSubmitDate, AutoSubmitSelect } from '@/components/auto-submit'
import { checklistProgress } from '@/lib/work-schedule'
import { formatDateTime, formatDueDate, isOverdue, serviceLabel, todayInBusinessTime } from '@/lib/team-projects'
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
  'w-full rounded-md border border-[#e7e2d3] bg-white px-2 py-1.5 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50 disabled:text-gray-500'
const dateCls =
  'rounded border border-transparent bg-transparent px-1.5 py-0.5 text-sm text-gray-900 outline-none hover:border-[#e7e2d3] focus:border-gray-900 disabled:cursor-default disabled:hover:border-transparent'
const labelCls = 'font-mono text-[11px] uppercase tracking-[.025em] text-gray-500'
const icon = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

function Prop({ glyph, label, children }: { glyph: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 border-t border-[#ece6d3] px-4 py-3 first:border-t-0">
      <span className="flex w-40 flex-none items-center gap-2 pt-0.5 text-sm text-gray-500">
        {glyph}
        {label}
      </span>
      <div className="min-w-0 flex-1 text-sm">{children}</div>
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[160px_1fr] items-center gap-4 border-t border-[#f0ece0] py-3 text-sm first:border-t-0">
      <dt className="text-gray-500">{label}</dt>
      <dd className="min-w-0 text-gray-900">{children}</dd>
    </div>
  )
}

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

  const showInternal = project.internal_status_id !== null
  const target = { projectId: project.id }
  const [clientStatuses, internalStatuses, staff, comments, notes, files, items, repeat, cycles, tasks] = await Promise.all([
    listStatuses('client'),
    listStatuses('internal'),
    listStaffDirectory(),
    listComments(projectId),
    listNotes(projectId),
    listProjectFiles(projectId),
    showInternal ? listChecklist(target) : Promise.resolve([]),
    showInternal ? getRecurrence(target) : Promise.resolve(null),
    showInternal ? listCycles(target) : Promise.resolve([]),
    showInternal ? listInternalTasks() : Promise.resolve([]),
  ])

  // Edit history, only for the items that were edited (staff only; the database refuses anyone else).
  const history: Record<string, HistoryEntry[]> = {}
  await Promise.all([
    ...comments.filter((c) => (c.edit_count ?? 0) > 0).map(async (c) => (history[c.id] = await getHistory('comment', c.id))),
    ...notes.filter((n) => (n.edit_count ?? 0) > 0).map(async (n) => (history[n.id] = await getHistory('note', n.id))),
  ])

  // The monthly audit that belongs to this service, if there is one and this person may see it.
  const audit = tasks.find((t) => t.project_id === project.id && t.origin === 'audit') ?? null
  const auditItems = audit ? await listTaskChecklist({ taskId: audit.id }) : []
  const auditStatus = audit ? internalStatuses.find((s) => s.id === audit.status_id) : undefined
  const auditAssignee = audit ? staff.find((s) => s.user_id === audit.assignee_user_id) : undefined

  const today = todayInBusinessTime()
  const canEditClient = ctx.can('edit_client_status')
  const canManage = ctx.can('assign_and_set_due')
  const canEditInternal = ctx.can('edit_internal_work')
  const canToggleComments = ctx.role === 'admin' || ctx.role === 'account_manager'
  const internalOverdue = isOverdue(project.internal_due_date, today) && project.internal_status_key !== 'complete'
  const assignedIds = new Set(project.internal_assignees.map((a) => a.user_id))
  const addable = staff.filter((s) => !assignedIds.has(s.user_id))
  const progress = checklistProgress(items)
  const clientFiles = files.filter((f) => f.visibility === 'client')

  // The one-click button next to the quick links: finish, start again, or reopen.
  const internalKey = project.internal_status_key
  const completeId = internalStatuses.find((s) => s.key === 'complete')?.id
  const progressId = internalStatuses.find((s) => s.key === 'in_progress')?.id
  const quick =
    showInternal && canEditInternal
      ? internalKey === 'complete'
        ? { label: 'Reopen', statusId: progressId, dark: false }
        : internalKey === 'scheduled'
          ? { label: 'Start now', statusId: progressId, dark: false }
          : { label: 'Mark complete', statusId: completeId, dark: true }
      : null

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 py-4 group-data-[compact=true]/shell:py-3">
      <div className="min-w-0">
        <p className="mb-1 text-sm text-gray-500 group-data-[compact=true]/shell:hidden">
          <Link href="/team" className="hover:text-gray-900 hover:underline">Work</Link>
          <span className="mx-1.5">/</span>
          <Link href={`/team/agencies/${project.agency_id}`} className="hover:text-gray-900 hover:underline">{project.agency_name}</Link>
          <span className="mx-1.5">/</span>
          <Link href={`/team/agencies/${project.agency_id}?account=${project.account_id}`} className="hover:text-gray-900 hover:underline">{project.account_name}</Link>
        </p>
        <h1 className="truncate text-[28px] font-semibold leading-tight tracking-tight text-gray-900 group-data-[compact=true]/shell:text-xl">
          {project.title}
        </h1>
      </div>
      <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
        <div>
          <p className={`${labelCls} mb-1 group-data-[compact=true]/shell:hidden`}>Account manager</p>
          <form action={setClientAssignee}>
            <input type="hidden" name="project_id" value={project.id} />
            <PersonSelect ariaLabel="Account manager" name="assignee_id" value={project.client_assignee} people={staff} emptyLabel="Nobody yet" disabled={!canManage} />
          </form>
        </div>
        <div>
          <p className={`${labelCls} mb-1 group-data-[compact=true]/shell:hidden`}>Client status</p>
          <form action={setClientStatus}>
            <input type="hidden" name="project_id" value={project.id} />
            <PillSelect
              ariaLabel="Client status"
              name="status_id"
              value={project.client_status_id}
              options={clientStatuses}
              color={project.client_status_color}
              label={project.client_status_label}
              disabled={!canEditClient}
            />
          </form>
        </div>
        <div>
          <p className={`${labelCls} mb-1 group-data-[compact=true]/shell:hidden`}>Client due date</p>
          <form action={setClientDueDate}>
            <input type="hidden" name="project_id" value={project.id} />
            <AutoSubmitDate name="due" defaultValue={project.client_due_date} disabled={!canEditClient} className={dateCls} />
          </form>
        </div>
      </div>
    </div>
  )

  const left = (
    <>
      {error && <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {saved && !error && <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

      {showInternal && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <JumpChip target="c-checklist">
              Checklist <span className="font-semibold text-gray-900">{progress.total > 0 ? `${progress.done}/${progress.total}` : '0'}</span>
            </JumpChip>
            <JumpChip target="c-updates">
              Updates <span className="font-semibold text-gray-900">{notes.length}</span>
            </JumpChip>
            <JumpChip target="c-files">
              Files <span className="font-semibold text-gray-900">{clientFiles.length}</span>
            </JumpChip>
          </div>
          {quick && quick.statusId && (
            <form action={setInternalStatus}>
              <input type="hidden" name="project_id" value={project.id} />
              <input type="hidden" name="status_id" value={quick.statusId} />
              <button
                type="submit"
                className={`rounded px-4 py-2 text-sm font-semibold ${quick.dark ? 'bg-[#1a1a1a] text-white hover:bg-black' : 'border border-[#e7e2d3] bg-white text-gray-800 hover:border-gray-400'}`}
              >
                {quick.dark ? '✓ ' : ''}
                {quick.label}
              </button>
            </form>
          )}
        </div>
      )}

      {showInternal && (
        <section className="mb-8 bg-[#fbf8f0]" aria-label="Team only">
          <Prop
            label="Internal status"
            glyph={<svg {...icon}><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></svg>}
          >
            <form action={setInternalStatus} className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <input type="hidden" name="project_id" value={project.id} />
              <PillSelect
                ariaLabel="Internal status"
                name="status_id"
                value={project.internal_status_id!}
                options={internalStatuses}
                color={project.internal_status_color}
                label={project.internal_status_label ?? ''}
                disabled={!canEditInternal}
                light
              />
            </form>
            {ctx.role !== 'ads_manager' && (
              <form action={setSyncStatus} className="mt-2">
                <input type="hidden" name="project_id" value={project.id} />
                <AutoSubmitCheckbox name="sync" defaultChecked={project.internal_sync_status} disabled={!canManage} label="Sync status" />
              </form>
            )}
          </Prop>

          <Prop
            label="Internal owner"
            glyph={<svg {...icon}><circle cx="12" cy="8" r="3.5" /><path d="M5 20c1-4 4-5.5 7-5.5s6 1.5 7 5.5" /></svg>}
          >
            {project.internal_assignees.length === 0 ? (
              <p className="text-gray-500">Nobody assigned yet.</p>
            ) : (
              <ul className="space-y-1.5">
                {project.internal_assignees.map((a) => (
                  <li key={a.user_id} className="flex items-center gap-2">
                    <Avatar name={a.name} size={28} />
                    <span className="font-medium text-gray-900">{a.name}</span>
                    <span className="font-mono text-[10px] uppercase tracking-wide text-gray-500">{a.role.replace('_', ' ')}</span>
                    {canManage && (
                      <form action={removeInternalAssignee} className="ml-1">
                        <input type="hidden" name="project_id" value={project.id} />
                        <input type="hidden" name="staff_id" value={a.user_id} />
                        <button type="submit" className="font-sans! text-xs normal-case! tracking-normal! text-gray-500 hover:text-gray-900 hover:underline">Remove</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canManage && addable.length > 0 && (
              <form action={addInternalAssignee} className="mt-2">
                <input type="hidden" name="project_id" value={project.id} />
                <AutoSubmitSelect name="staff_id" defaultValue="" className={`${fieldCls} max-w-[220px]`}>
                  <option value="" disabled>Add someone…</option>
                  {addable.map((s) => (
                    <option key={s.user_id} value={s.user_id}>{s.display_name}</option>
                  ))}
                </AutoSubmitSelect>
              </form>
            )}
          </Prop>

          {project.requested_by_name && (
            <Prop
              label="Requested by"
              glyph={<svg {...icon}><rect x="4" y="6" width="16" height="12" rx="2" /><path d="M4 8l8 6 8-6" /></svg>}
            >
              <span className="inline-flex items-center gap-2">
                <Avatar name={project.requested_by_name} size={28} />
                <span className="font-medium text-gray-900">{project.requested_by_name}</span>
                <span className="text-gray-500">{project.agency_name}</span>
              </span>
            </Prop>
          )}

          <Prop
            label="Due date"
            glyph={<svg {...icon}><rect x="5" y="6" width="14" height="13" rx="2" /><path d="M5 10h14M9 4v4M15 4v4" /></svg>}
          >
            <form action={setInternalDueDate} className="flex items-center gap-3">
              <input type="hidden" name="project_id" value={project.id} />
              <AutoSubmitDate name="due" defaultValue={project.internal_due_date} disabled={!canManage} className={dateCls} />
              {project.internal_due_date && (
                <span className={`text-xs ${internalOverdue ? 'font-semibold text-red-700' : 'text-gray-500'}`}>
                  {formatDueDate(project.internal_due_date, today)}
                  {internalOverdue ? ' (overdue)' : ''}
                </span>
              )}
            </form>
            <div className="mt-2">
              <RepeatEditor
                target={target}
                repeat={repeat}
                dueDate={project.internal_due_date}
                today={today}
                canChange={ctx.can('manage_forms_and_recurrence')}
              />
            </div>
          </Prop>
        </section>
      )}

      <div className="space-y-6">
        <Section id="c-details" title="Project details">
          <dl>
            {canManage ? (
              <Row label="Title">
                <form action={setTitle} className="flex items-center gap-2">
                  <input type="hidden" name="project_id" value={project.id} />
                  <input name="title" defaultValue={project.title} maxLength={200} className={fieldCls} />
                  <button type="submit" className="rounded border border-[#e7e2d3] bg-white px-3 py-1.5 font-sans! text-xs font-semibold normal-case! tracking-normal! text-gray-800 hover:border-gray-400">Save</button>
                </form>
              </Row>
            ) : null}
            {project.service_key && <Row label="Service">{serviceLabel(project.service_key)}</Row>}
            <Row label="Agency">
              <Link href={`/team/agencies/${project.agency_id}`} className="hover:underline">{project.agency_name}</Link>
            </Row>
            <Row label="Client">
              <Link href={`/team/agencies/${project.agency_id}?account=${project.account_id}`} className="hover:underline">{project.account_name}</Link>
            </Row>
            {project.credit_cost !== null && <Row label="Credits">{project.credit_cost} credits</Row>}
            <Row label="Created">{formatDateTime(project.created_at)}</Row>
            <Row label="Last changed">{formatDateTime(project.updated_at)}</Row>
            {project.closed_at && <Row label="Closed">{formatDateTime(project.closed_at)}</Row>}
          </dl>
        </Section>

        {audit && (
          <Section id="c-audit" title="Monthly audit" aside="Account manager and above">
            <div className="rounded-md border border-[#cfe0fb] bg-[#eaf2fe] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                  {auditStatus && <StatusPill color={auditStatus.color} label={auditStatus.label} light />}
                  {audit.due_date && <span className="text-gray-800">Due {formatDueDate(audit.due_date, today)}</span>}
                  {auditAssignee && (
                    <span className="inline-flex items-center gap-2 text-gray-800">
                      <Avatar name={auditAssignee.display_name} size={24} />
                      {auditAssignee.display_name}
                    </span>
                  )}
                  <span className="text-gray-600">
                    {checklistProgress(auditItems).done} of {auditItems.length} ticked
                  </span>
                </div>
                <Link href={`/team/tasks/${audit.id}`} className="rounded bg-[#1a1a1a] px-3 py-1.5 text-sm font-semibold text-white hover:bg-black">
                  Open audit
                </Link>
              </div>
            </div>
          </Section>
        )}

        {showInternal && (
          <Section id="c-checklist" title="Checklist" count={progress.total > 0 ? `${progress.done} of ${progress.total}` : undefined} aside="Team only">
            <ChecklistBody
              target={target}
              items={items}
              repeat={repeat}
              cycles={cycles}
              dueDate={project.internal_due_date}
              today={today}
              canWork={canEditInternal}
            />
          </Section>
        )}

        {showInternal && (
          <Section id="c-updates" title="Project updates" count={notes.length} aside="Team only">
            <ConversationPanel
              projectId={project.id}
              kind="note"
              items={notes}
              files={files.filter((f) => f.visibility === 'internal')}
              history={history}
              isAdmin={ctx.role === 'admin'}
              canPost={canEditInternal}
              collapseAfter={5}
            />
          </Section>
        )}

        <Section id="c-files" title="Files" count={clientFiles.length} defaultOpen={false}>
          {clientFiles.length === 0 ? (
            <p className="text-sm text-gray-500">No files shared in the client comments yet.</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {clientFiles.map((f) => (
                <FileLink key={f.id} fileId={f.id} name={f.file_name} size={f.size_bytes} />
              ))}
            </div>
          )}
        </Section>
      </div>

      <p className="mt-10 text-xs text-gray-500">
        {ROLE_LABEL[ctx.role]} view · Created {formatDateTime(project.created_at)}
        {project.closed_at ? ` · Closed ${formatDateTime(project.closed_at)}` : ''}
      </p>
    </>
  )

  const right = (
    <>
      <div className="flex items-baseline gap-2">
        <p className="text-base font-semibold text-gray-900">Comments</p>
        <span className="text-sm text-gray-500">{comments.length}</span>
        <span className="ml-auto font-mono text-[11px] uppercase tracking-[.025em] text-gray-500">Agency sees these</span>
      </div>
      <ConversationPanel
        projectId={project.id}
        kind="comment"
        items={comments}
        files={files.filter((f) => f.visibility === 'client')}
        history={history}
        isAdmin={ctx.role === 'admin'}
        canPost={ctx.can('post_client_comment')}
        fill
        afterComposer={
          <form action={setCommentsAsAssignee} className="mt-3 flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <input type="hidden" name="project_id" value={project.id} />
            <span className={labelCls}>Comment as</span>
            <AutoSubmitSelect
              name="on"
              defaultValue={project.comments_as_assignee ? 'true' : 'false'}
              disabled={!canToggleComments}
              className="rounded border border-[#e7e2d3] bg-white px-2 py-1 text-sm text-gray-900 outline-none focus:border-gray-900 disabled:bg-gray-50 disabled:text-gray-600"
            >
              <option value="false">Whoever writes it</option>
              <option value="true">{project.client_assignee_name ? `${project.client_assignee_name} (assigned)` : 'The assigned person'}</option>
            </AutoSubmitSelect>
            {!canToggleComments && <span className="basis-full text-xs text-gray-500">Set by an account manager.</span>}
          </form>
        }
      />
    </>
  )

  return <ProjectShell header={header} left={left} right={right} />
}
