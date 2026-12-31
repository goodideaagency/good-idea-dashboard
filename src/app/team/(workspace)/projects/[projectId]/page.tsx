import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { getTeamContext, ROLE_LABEL } from '@/lib/team-auth'
import {
  getAccountProfile,
  getHistory,
  getProjectAnswers,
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
  listTeamProjects,
  type HistoryEntry,
} from '@/lib/team-data'
import { Avatar, initialsOf } from '@/components/team-ui'
import { AccountQuickView, type AccountViewData } from '@/components/pp/account-view'
import { checklistProgress } from '@/lib/work-schedule'
import { ImagePreview } from '@/components/image-preview'
import { isPreviewImage, previewSrc } from '@/lib/preview'
import { formatBytes } from '@/lib/files'
import { isOverdue, serviceLabel, todayInBusinessTime } from '@/lib/team-projects'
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
  setCreditCost,
} from '../../actions'
import { PPShell, QuickChip } from '@/components/pp/shell'
import { Popover } from '@/components/pp/popover'
import { CHEV } from '@/components/pp/icons'
import { PPSection } from '@/components/pp/section'
import { Clamp } from '@/components/pp/clamp'
import { DateField } from '@/components/pp/date-field'
import { InlineEdit } from '@/components/pp/inline-edit'
import { PPPill, LOCK, CHECK_SM, TICK, Icon16 } from '@/components/pp/pill'
import { RepeatPopover } from '@/components/pp/repeat'
import { CheckRows, PastRounds } from '@/components/pp/checklist'
import { AuditCard } from '@/components/pp/audit'
import { UpdatesSection } from '@/components/pp/updates'
import { Message } from '@/components/pp/message'
import { CommentsPane, type PaneItem } from '@/components/pp/comments'
import { PPComposer } from '@/components/pp/composer'
import { PPFileLink } from '@/components/pp/file-link'
import { dateOnly, dayKey, dayLabel, dueWord, shortDate } from '@/components/pp/format'
import { wakeDueWork } from '@/lib/wake'

const qIcon = (path: React.ReactNode) => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {path}
  </svg>
)

const MARK_ICON = (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12l5 5 9-10" />
  </svg>
)
const CAL = (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="4.5" y="5.5" width="15" height="14" rx="2" />
    <path d="M4.5 10h15M9 3.5v4M15 3.5v4" />
  </svg>
)
const DAY_MS = 86_400_000
const WAKE_LEAD_DAYS = 5 // matches wake_scheduled_work(p_lead) in migration 0034

// "Active Dec 14" for work that is Scheduled: it wakes up five days before it is due.
function activeFrom(due: string | null, today: string): string | null {
  if (!due) return null
  const t = Date.parse(due + 'T00:00:00Z') - WAKE_LEAD_DAYS * DAY_MS
  const iso = new Date(t).toISOString().slice(0, 10)
  return dueWord(iso < today ? today : iso, today)
}

function Person({ name, role }: { name: string; role?: string }) {
  return (
    <span className="pp-one">
      <Avatar name={name} size={28} />
      <span className="pp-nm">{name}</span>
      {role && (
        <span className="pp-mu" style={{ fontSize: 12 }}>
          {role}
        </span>
      )}
    </span>
  )
}

export default async function TeamProjectPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { projectId } = await params
  const { error, saved } = await searchParams

  // Not a real id, or not a project this person may see: the same "not found" either way.
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) notFound()
  await wakeDueWork()
  const project = await getTeamProject(projectId)
  if (!project) notFound()

  const showInternal = project.internal_status_id !== null
  const target = { projectId: project.id }
  const [clientStatuses, internalStatuses, staff, comments, notes, files, items, repeat, cycles, tasks, answers] = await Promise.all([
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
    getProjectAnswers(projectId),
  ])

  // Edit history, only for the items that were edited (staff only; the database refuses anyone else).
  const history: Record<string, HistoryEntry[]> = {}
  await Promise.all([
    ...comments.filter((c) => (c.edit_count ?? 0) > 0).map(async (c) => (history[c.id] = await getHistory('comment', c.id))),
    ...notes.filter((n) => (n.edit_count ?? 0) > 0).map(async (n) => (history[n.id] = await getHistory('note', n.id))),
  ])

  // The monthly audit that belongs to this service, if there is one and this person may see it.
  const audit = tasks.find((t) => t.project_id === project.id && t.origin === 'audit') ?? null
  const [auditItems, auditCycles, auditRepeat] = audit
    ? await Promise.all([listChecklist({ taskId: audit.id }), listCycles({ taskId: audit.id }), getRecurrence({ taskId: audit.id })])
    : [[], [], null]
  const auditStatus = audit ? (internalStatuses.find((s) => s.id === audit.status_id) ?? null) : null
  const auditAssignee = audit ? (staff.find((s) => s.user_id === audit.assignee_user_id)?.display_name ?? project.client_assignee_name) : null

  const today = todayInBusinessTime()
  const isAds = ctx.role === 'ads_manager'

  // The account quick view. An ads manager sees the team's own status, everyone else the client's,
  // as on the tables. Only projects this person can already see are listed.
  const [profile, allProjects] = await Promise.all([getAccountProfile(project.account_id), listTeamProjects()])
  const accountView: AccountViewData | null = profile && {
    name: profile.profile.name,
    website: profile.profile.website,
    logoUrl: profile.profile.logo_url,
    initials: initialsOf(profile.profile.name.split(/\s+/).slice(0, 2).join(' ')),
    files: profile.files.map((f) => ({ id: f.id, name: f.file_name, size: Number(f.size_bytes), date: shortDate(dayKey(f.uploaded_at)) })),
    projects: allProjects
      .filter((p) => p.account_id === project.account_id)
      .map((p) => ({
        id: p.id,
        title: p.title,
        statusLabel: (isAds ? p.internal_status_label : null) ?? p.client_status_label,
        statusColor: (isAds ? p.internal_status_color : null) ?? p.client_status_color,
      })),
  }
  const isAdmin = ctx.role === 'admin'
  const canEditClient = ctx.can('edit_client_status')
  const canManage = ctx.can('assign_and_set_due')
  const canEditInternal = ctx.can('edit_internal_work')
  const canToggleComments = isAdmin || ctx.role === 'account_manager'
  const internalOverdue = isOverdue(project.internal_due_date, today) && project.internal_status_key !== 'complete'
  const assignedIds = new Set(project.internal_assignees.map((a) => a.user_id))
  const progress = checklistProgress(items)
  const clientFiles = files.filter((f) => f.visibility === 'client')
  const teamFiles = files.filter((f) => f.visibility === 'internal')
  const managers = staff.filter((s) => s.role === 'admin' || s.role === 'account_manager')

  // The one-click button above the properties: finish, start again, or reopen.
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
  const readyToClose = !isAds && internalKey === 'complete' && !project.client_status_done
  const activeText = internalKey === 'scheduled' ? activeFrom(project.internal_due_date, today) : null

  // ---- header ----------------------------------------------------------------------------
  const header = (
    <>
      <div style={{ minWidth: 0 }}>
        <nav className="pp-crumbs" aria-label="Where this project lives">
          <Link href={`/team/agencies/${project.agency_id}`}>{project.agency_name}</Link>
          <span>/</span>
          <Link href={`/team/agencies/${project.agency_id}?account=${project.account_id}`}>{project.account_name}</Link>
        </nav>
        <h1 className="pp-h1">{project.title}</h1>
      </div>

      <div className="pp-meta">
        <div className="pp-fld">
          <div className="pp-k">Account manager</div>
          <div className="pp-v">
            {canManage ? (
              <Popover
                ariaLabel="Account manager"
                trigger={
                  <>
                    {project.client_assignee_name ? <Avatar name={project.client_assignee_name} size={28} /> : <span className="pp-dashav" />}
                    <span className="pp-nm">{project.client_assignee_name ?? 'Nobody yet'}</span>
                    {CHEV}
                  </>
                }
              >
                <>
                  {managers.map((s) => (
                    <form key={s.user_id} action={setClientAssignee}>
                      <input type="hidden" name="project_id" value={project.id} />
                      <input type="hidden" name="assignee_id" value={s.user_id} />
                      <button type="submit" className="pp-optbtn pp-o pp-po">
                        <Avatar name={s.display_name} size={24} />
                        <span>
                          <span className="pp-pn">{s.display_name}</span>
                          <span className="pp-prl">{ROLE_LABEL[s.role as keyof typeof ROLE_LABEL] ?? s.role}</span>
                        </span>
                        {s.user_id === project.client_assignee ? TICK : null}
                      </button>
                    </form>
                  ))}
                  {project.client_assignee && (
                    <form key="nobody" action={setClientAssignee}>
                      <input type="hidden" name="project_id" value={project.id} />
                      <input type="hidden" name="assignee_id" value="" />
                      <button type="submit" className="pp-optbtn pp-o" style={{ color: '#6b7280' }}>
                        Nobody
                      </button>
                    </form>
                  )}
                </>
              </Popover>
            ) : (
              <span className="pp-ssel" style={{ cursor: 'default' }}>
                {project.client_assignee_name ? <Avatar name={project.client_assignee_name} size={28} /> : <span className="pp-dashav" />}
                <span className="pp-nm">{project.client_assignee_name ?? 'Nobody yet'}</span>
              </span>
            )}
          </div>
        </div>

        <div className="pp-fld">
          <div className="pp-k">Client status</div>
          <div className="pp-v">
            {canEditClient ? (
              <Popover
                ariaLabel="Client status"
                trigger={
                  <>
                    <PPPill color={project.client_status_color} label={project.client_status_label} />
                    {CHEV}
                  </>
                }
              >
                {clientStatuses.map((s) => {
                  const locked = isAds && s.is_done
                  return (
                    <form key={s.id} action={setClientStatus}>
                      <input type="hidden" name="project_id" value={project.id} />
                      <input type="hidden" name="status_id" value={s.id} />
                      <button
                        type="submit"
                        disabled={locked}
                        title={locked ? 'Only an account manager or admin closes a project for the agency.' : undefined}
                        className={`pp-optbtn pp-o pp-pillopt${locked ? ' pp-lockedopt' : ''}`}
                      >
                        <PPPill color={s.color} label={s.label} />
                        {locked ? LOCK : s.id === project.client_status_id ? TICK : null}
                      </button>
                    </form>
                  )
                })}
              </Popover>
            ) : (
              <PPPill color={project.client_status_color} label={project.client_status_label} />
            )}
            {readyToClose && (
              <span className="pp-rtc" title="Finished on our side. Set the client status to Complete to close it for the agency.">
                Ready to close
              </span>
            )}
          </div>
        </div>

        <div className="pp-fld">
          <div className="pp-k">Client due date</div>
          <div className="pp-v">
            <form action={setClientDueDate}>
              <input type="hidden" name="project_id" value={project.id} />
              <DateField
                name="due"
                ariaLabel="Client due date"
                value={project.client_due_date}
                text={dueWord(project.client_due_date, today)}
                disabled={!canEditClient}
                late={isOverdue(project.client_due_date, today) && !project.client_status_done}
              />
            </form>
          </div>
        </div>
      </div>
    </>
  )

  // ---- left column -----------------------------------------------------------------------
  const left = (
    <>
      {showInternal && (
        <div className="pp-quickrow">
          <div className="pp-quick">
            {audit && (
              <QuickChip
                target="c-audit"
                icon={qIcon(<path d="M9 12l2 2 4-4M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />)}
                label="Audit"
                value={auditStatus?.key === 'scheduled' ? (audit.due_date ? dueWord(audit.due_date, today) : '–') : `${checklistProgress(auditItems).done}/${auditItems.length}`}
              />
            )}
            <QuickChip target="c-checklist" icon={qIcon(<path d="M4 6l2 2 3-3.5M4 14l2 2 3-3.5M12 7h8M12 15h8" />)} label="Checklist" value={`${progress.done}/${progress.total}`} />
            <QuickChip target="c-updates" icon={qIcon(<path d="M4 5h16v11H9l-5 4z" />)} label="Updates" value={notes.length} />
            <QuickChip
              target="c-files"
              icon={qIcon(<path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />)}
              label="Files"
              value={clientFiles.length}
            />
          </div>
          {quick && quick.statusId && (
            <form action={setInternalStatus}>
              <input type="hidden" name="project_id" value={project.id} />
              <input type="hidden" name="status_id" value={quick.statusId} />
              <button type="submit" className={quick.dark ? 'pp-btn-d' : 'pp-btn-s'}>
                {quick.dark && MARK_ICON}
                {quick.label}
              </button>
            </form>
          )}
        </div>
      )}

      {showInternal && (
        <section className="pp-props" aria-label="Team only">
          <div className="pp-pr">
            <span className="pp-k">
              <Icon16>
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
              </Icon16>
              Internal status
            </span>
            <span className="pp-v">
              {canEditInternal ? (
                <Popover
                  ariaLabel="Internal status"
                  trigger={
                    <>
                      <PPPill color={project.internal_status_color} label={project.internal_status_label ?? ''} light />
                      {CHEV}
                    </>
                  }
                >
                  {internalStatuses.map((s) => (
                    <form key={s.id} action={setInternalStatus}>
                      <input type="hidden" name="project_id" value={project.id} />
                      <input type="hidden" name="status_id" value={s.id} />
                      <button type="submit" className="pp-optbtn pp-o pp-pillopt">
                        <PPPill color={s.color} label={s.label} light />
                        {s.id === project.internal_status_id ? TICK : null}
                      </button>
                    </form>
                  ))}
                </Popover>
              ) : (
                <PPPill color={project.internal_status_color} label={project.internal_status_label ?? ''} light />
              )}
              {!isAds && (
                <span className="pp-lnk">
                  <form action={setSyncStatus} className="pp-syncform">
                    <input type="hidden" name="project_id" value={project.id} />
                    <input type="hidden" name="sync" value={project.internal_sync_status ? 'off' : 'on'} />
                    <button
                      type="submit"
                      role="checkbox"
                      aria-checked={project.internal_sync_status}
                      disabled={!canManage}
                      className={`pp-sync${project.internal_sync_status ? ' pp-on' : ''}`}
                      title="When checked, changing the internal status also sets the client status to the same word (not Ongoing, Scheduled or Complete)."
                    >
                      <span className="pp-bx">{project.internal_sync_status ? CHECK_SM : null}</span>
                      Sync status
                    </button>
                  </form>
                </span>
              )}
              {activeText && (
                <span className="pp-sched">
                  {CAL}
                  Active {activeText}
                </span>
              )}
            </span>
          </div>

          <div className="pp-pr">
            <span className="pp-k">
              <Icon16>
                <circle cx="12" cy="8" r="3.6" />
                <path d="M5 20c.9-3.8 3.9-5.8 7-5.8s6.1 2 7 5.8" />
              </Icon16>
              Internal owner
            </span>
            <span className="pp-v">
              {canManage ? (
                <Popover
                  ariaLabel="Internal owner"
                  trigger={
                    project.internal_assignees.length === 0 ? (
                      <>
                        <span className="pp-dashav" />
                        <span className="pp-nm" style={{ color: '#6b7280', fontWeight: 400 }}>
                          Nobody assigned yet
                        </span>
                        {CHEV}
                      </>
                    ) : (
                      <>
                        <span className="pp-owners">
                          {project.internal_assignees.map((a) => (
                            <Person key={a.user_id} name={a.name} />
                          ))}
                        </span>
                        {CHEV}
                      </>
                    )
                  }
                >
                  {staff.map((s) => {
                    const on = assignedIds.has(s.user_id)
                    return (
                      <form key={s.user_id} action={on ? removeInternalAssignee : addInternalAssignee}>
                        <input type="hidden" name="project_id" value={project.id} />
                        <input type="hidden" name="staff_id" value={s.user_id} />
                        <button type="submit" className="pp-optbtn pp-o pp-po">
                          <Avatar name={s.display_name} size={24} />
                          <span>
                            <span className="pp-pn">{s.display_name}</span>
                            <span className="pp-prl">{ROLE_LABEL[s.role as keyof typeof ROLE_LABEL] ?? s.role}</span>
                          </span>
                          {on ? TICK : null}
                        </button>
                      </form>
                    )
                  })}
                </Popover>
              ) : project.internal_assignees.length === 0 ? (
                <span className="pp-mu">Nobody assigned yet</span>
              ) : (
                <span className="pp-owners">
                  {project.internal_assignees.map((a) => (
                    <Person key={a.user_id} name={a.name} />
                  ))}
                </span>
              )}
            </span>
          </div>

          {project.requested_by_name && (
            <div className="pp-pr">
              <span className="pp-k">
                <Icon16>
                  <rect x="3.5" y="5.5" width="17" height="13" rx="1.5" />
                  <path d="M4 7l8 6 8-6" />
                </Icon16>
                Requested by
              </span>
              <span className="pp-v">
                <Avatar name={project.requested_by_name} size={28} />
                <span style={{ fontWeight: 500 }}>{project.requested_by_name}</span>
                <span style={{ color: '#6b7280' }}>{project.agency_name}</span>
              </span>
            </div>
          )}

          <div className="pp-pr">
            <span className="pp-k">
              <Icon16>
                <rect x="4" y="5" width="16" height="15" rx="1" />
                <path d="M4 10h16M9 3v4M15 3v4" />
              </Icon16>
              Due date
            </span>
            <span className="pp-v">
              <form action={setInternalDueDate}>
                <input type="hidden" name="project_id" value={project.id} />
                <DateField
                  name="due"
                  ariaLabel="Internal due date"
                  value={project.internal_due_date}
                  text={dueWord(project.internal_due_date, today)}
                  disabled={!canManage}
                  late={internalOverdue}
                />
              </form>
              <RepeatPopover target={target} repeat={repeat} dueDate={project.internal_due_date} today={today} canChange={ctx.can('manage_forms_and_recurrence')} />
            </span>
          </div>
        </section>
      )}

      <PPSection id="c-details" title="Project details">
        <Clamp rows=".pp-fa, .pp-fr" noun="field">
          <div className="pp-fa">
            <span className="pp-k">Account</span>
            <span className="pp-v">
              {project.account_name}
              {accountView && <AccountQuickView account={accountView} />}
            </span>
          </div>
          {answers.map((r, i) => (
            <div key={i} className="pp-fa">
              <span className="pp-k">{r.q}</span>
              <span className="pp-v pp-answer">{r.a}</span>
            </div>
          ))}
          <div className="pp-metaRows">
            {project.service_key && (
              <div className="pp-fr">
                <span className="pp-k">Service</span>
                <span className="pp-v">{serviceLabel(project.service_key)}</span>
              </div>
            )}
            {project.credit_cost !== null && (
              <div className="pp-fr">
                <span className="pp-k">Credits</span>
                <span className="pp-v">
                  {canManage ? (
                    <InlineEdit
                      key={project.credit_cost}
                      action={setCreditCost}
                      projectId={project.id}
                      name="credits"
                      value={String(project.credit_cost)}
                      text={`${project.credit_cost} ${project.credit_cost === 1 ? 'credit' : 'credits'}`}
                      label="credits"
                      numeric
                    />
                  ) : (
                    `${project.credit_cost} ${project.credit_cost === 1 ? 'credit' : 'credits'}`
                  )}
                </span>
              </div>
            )}
            <div className="pp-fr">
              <span className="pp-k">Added</span>
              <span className="pp-v">{dateOnly(project.created_at)}</span>
            </div>
            {project.closed_at && (
              <div className="pp-fr">
                <span className="pp-k">Closed</span>
                <span className="pp-v">{dateOnly(project.closed_at)}</span>
              </div>
            )}
            {canManage && (
              <div className="pp-fr">
                <span className="pp-k">Title</span>
                <span className="pp-v">
                  <InlineEdit key={project.title} action={setTitle} projectId={project.id} name="title" value={project.title} text={project.title} label="title" />
                </span>
              </div>
            )}
          </div>
        </Clamp>
      </PPSection>

      {audit && (
        <AuditCard
          projectId={project.id}
          audit={audit}
          items={auditItems}
          cycles={auditCycles}
          repeat={auditRepeat}
          status={auditStatus}
          assignee={auditAssignee ?? null}
          canWork={canEditInternal}
          today={today}
          startId={progressId}
        />
      )}

      {showInternal && (
        <PPSection id="c-checklist" title="Checklist" count={progress.total > 0 ? `${progress.done} of ${progress.total}` : undefined} aside={<span className="pp-team">Team only</span>}>
          <CheckRows target={target} items={items} canWork={canEditInternal} />
          <PastRounds cycles={cycles} noun="rounds" />
        </PPSection>
      )}

      {showInternal && (
        <UpdatesSection
          count={notes.length}
          canPost={canEditInternal}
          composer={<PPComposer projectId={project.id} kind="note" placeholder="Write an update for the team" sendLabel="Post update" cancelable />}
          list={
            <ol className="pp-upd">
              {[...notes]
                .sort((a, b) => b.created_at.localeCompare(a.created_at))
                .map((n) => (
                  <Message key={n.id} it={n} kind="note" projectId={project.id} files={teamFiles} history={history[n.id] ?? []} isAdmin={isAdmin} />
                ))}
            </ol>
          }
        />
      )}

      <PPSection id="c-files" title="Files" count={clientFiles.length} defaultOpen={false}>
        {clientFiles.length === 0 ? (
          <p className="pp-empty">No files shared in the client comments yet.</p>
        ) : (
          clientFiles.map((f) => (
            <div key={f.id} className="pp-file">
              <span>
                {isPreviewImage(f.file_name) ? (
                  <>
                    <ImagePreview src={previewSrc(f.id)} name={f.file_name} sizeLabel={formatBytes(f.size_bytes)} look="row" />
                    <span className="pp-sz">{formatBytes(f.size_bytes)}</span>
                  </>
                ) : (
                  <PPFileLink fileId={f.id} name={f.file_name} size={f.size_bytes} variant="row" />
                )}
              </span>
              <span className="pp-vis">Client can see</span>
              <span className="pp-by">
                {dateOnly(f.uploaded_at).replace(/, \d{4}$/, '')} · {f.uploader_name}
              </span>
            </div>
          ))
        )}
      </PPSection>
    </>
  )

  // ---- the comment pane ------------------------------------------------------------------
  const paneItems: PaneItem[] = comments.map((c) => {
    const k = dayKey(c.created_at)
    const withFiles = clientFiles.some((f) => f.comment_id === c.id)
    return {
      id: c.id,
      day: k,
      dayLabel: dayLabel(k, today),
      text: `${c.body} ${c.author_label}`,
      hasFiles: withFiles,
      node: <Message key={c.id} it={c} kind="comment" projectId={project.id} files={clientFiles} history={history[c.id] ?? []} isAdmin={isAdmin} />,
    }
  })

  const assignedName = project.client_assignee_name
  const asLabel = project.comments_as_assignee && assignedName ? assignedName : 'Whoever writes it'
  const footer = (
    <>
      <span className="pp-lbl">Comment as</span>
      {canToggleComments ? (
        <Popover
          up
          ariaLabel="Comment as"
          trigger={
            <>
              <Avatar name={asLabel === 'Whoever writes it' ? ctx.displayName : asLabel} size={24} />
              <span className="pp-nm">{asLabel === 'Whoever writes it' ? ctx.displayName : asLabel}</span>
              <span className="pp-mu" style={{ fontSize: 12 }}>
                {asLabel === 'Whoever writes it' ? ROLE_LABEL[ctx.role] : 'Account manager'}
              </span>
              {CHEV}
            </>
          }
        >
          {(
            [
              ['false', 'Whoever writes it', 'Each comment shows its own writer'],
              ['true', assignedName ? `${assignedName} (assigned)` : 'The assigned person', 'Every comment shows the account manager'],
            ] as const
          ).map(([val, label, sub]) => (
            <form key={val} action={setCommentsAsAssignee}>
              <input type="hidden" name="project_id" value={project.id} />
              <input type="hidden" name="on" value={val} />
              <button type="submit" className="pp-optbtn pp-o pp-po">
                <span>
                  <span className="pp-pn">{label}</span>
                  <span className="pp-prl">{sub}</span>
                </span>
                {String(project.comments_as_assignee) === val ? TICK : null}
              </button>
            </form>
          ))}
        </Popover>
      ) : (
        <span className="pp-ssel pp-locked" title="Set by an account manager.">
          <Avatar name={asLabel === 'Whoever writes it' ? ctx.displayName : asLabel} size={24} />
          <span className="pp-nm">{asLabel === 'Whoever writes it' ? ctx.displayName : asLabel}</span>
          {LOCK}
        </span>
      )}
    </>
  )

  const right = (
    <CommentsPane
      items={paneItems}
      footer={footer}
      composer={
        ctx.can('post_client_comment') ? (
          <PPComposer projectId={project.id} kind="comment" placeholder="Write a comment..." sendLabel="Send" />
        ) : (
          <p className="pp-empty" style={{ padding: '16px 24px' }}>
            You can read the comments, but only account managers and admins can post them.
          </p>
        )
      }
    />
  )

  return <PPShell header={header} left={left} right={right} message={error ? { kind: 'err', text: error } : saved ? { kind: 'ok', text: saved } : null} />
}
