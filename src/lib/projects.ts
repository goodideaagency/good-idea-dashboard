import { templateKey } from '@/lib/services'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getManagedServiceByPriceId, getServiceByKey, getPaidProjectByKey } from '@/lib/service-catalog'
import { listFormDraftsForAgency } from '@/lib/form-drafts'

// One project as an agency sees it: the client-facing side only. `status` is the lower-case status
// name ("in progress", "ongoing", "complete"), which is what the Dashboard and Projects pages group by.
export type ProjectSummary = {
  id: string
  name: string
  serviceKey: string | null
  status: string
  statusLabel: string
  statusColor: string // a CSS colour for the status pill
  statusDone: boolean
  dueDate: string | null // ISO
  dateCreated: string | null // ISO
  assignees: string[]
  assigneeTitle: string | null
  creditCost: number | null
}

export type ProjectTask = ProjectSummary & {
  accountId: string
  accountName: string
  accountArchived: boolean
}

export type ProjectTasksResult = { tasks: ProjectTask[]; failedAccountNames: string[] }

// Status colours as the pill shows them. The workspace stores a colour NAME per status.
const PILL_HEX: Record<string, string> = {
  gray: '#87909e',
  purple: '#7b68ee',
  blue: '#4194f6',
  teal: '#1bbc9c',
  amber: '#e8a317',
  green: '#4fa83d',
  red: '#d9453b',
}

type AgencyProjectRow = {
  id: string
  account_id: string
  account_name: string
  account_archived: boolean
  title: string
  service_key: string | null
  status_label: string
  status_color: string
  status_done: boolean
  due_date: string | null
  assignee_name: string | null
  assignee_title: string | null
  credit_cost: number | null
  created_at: string
}

function toTask(r: AgencyProjectRow): ProjectTask {
  return {
    id: r.id,
    name: r.title,
    serviceKey: r.service_key,
    status: r.status_label.toLowerCase(),
    statusLabel: r.status_label,
    statusColor: PILL_HEX[r.status_color] ?? PILL_HEX.gray,
    statusDone: r.status_done,
    dueDate: r.due_date ? `${r.due_date}T12:00:00Z` : null,
    dateCreated: r.created_at,
    assignees: r.assignee_name ? [r.assignee_name] : [],
    assigneeTitle: r.assignee_title,
    creditCost: r.credit_cost,
    accountId: r.account_id,
    accountName: r.account_name,
    accountArchived: r.account_archived,
  }
}

// Every project across every client of the caller's own agency, from the workspace's own tables (the
// database function only ever returns the caller's agency). `failedAccountNames` is kept so the
// pages' "couldn't load" notice still works; one query now loads everything, so it is empty or the
// whole load fails.
export async function listProjectTasksForAgency(): Promise<ProjectTasksResult> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('agency_project_list')
  if (error) throw new Error(`Could not load projects: ${error.message}`)
  return { tasks: ((data ?? []) as AgencyProjectRow[]).map(toTask), failedAccountNames: [] }
}

// One project of the caller's own agency, or null (not theirs, or it does not exist).
export async function getAgencyProject(projectId: string): Promise<ProjectTask | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('agency_project_list', { p_project: projectId })
  if (error) throw new Error(`Could not load the project: ${error.message}`)
  const row = ((data ?? []) as AgencyProjectRow[])[0]
  return row ? toTask(row) : null
}

export type IncompleteForm = {
  label: string
  accountName: string
  status: 'draft' | 'not_started'
  updatedAt: string | null
  href: string
}

// Every form that still needs finishing for an agency: a saved draft
// (either kind -- someone started and didn't finish), or a paid
// managed-service subscription whose intake form was never even opened
// (no client-facing project exists for it yet). The latter is
// detected against real project state (`tasks`, already fetched by the
// caller via listProjectTasksForAgency) rather than the intake_submissions
// table -- that table is new, so checking it would wrongly flag every
// already-completed service set up before it existed.
export async function listIncompleteForms(
  agencyId: string,
  tasks: ProjectTask[]
): Promise<IncompleteForm[]> {
  const supabase = await createClient()
  const [{ data: subs }, drafts, { data: paidRows }] = await Promise.all([
    supabase
      .from('subscriptions')
      .select('account_id, stripe_price_id, created_at, accounts(name)')
      .eq('agency_id', agencyId)
      .in('status', ['active', 'trialing']),
    listFormDraftsForAgency(agencyId),
    supabase
      .from('paid_projects')
      .select('id, project_key, accounts(name)')
      .eq('agency_id', agencyId)
      .neq('status', 'submitted'),
  ])

  // Sent-in forms, only needed for services that can't be told apart by their
  // project name. Service-role read: the table has no policies, so it is scoped
  // to this agency here.
  const needsSubmissions = (subs ?? []).some(
    (s) => getManagedServiceByPriceId(s.stripe_price_id ?? '')?.trackIntakeBySubmission
  )
  const { data: sentForms } = needsSubmissions
    ? await createAdminClient()
        .from('intake_submissions')
        .select('account_id, context, created_at')
        .eq('agency_id', agencyId)
        .eq('kind', 'managed_service_intake')
        .neq('status', 'pending') // 'pending' means the project was never created
    : { data: [] }

  const results: IncompleteForm[] = []

  for (const sub of subs ?? []) {
    const priceId = sub.stripe_price_id
    const accountId = sub.account_id
    if (!priceId || !accountId) continue
    const service = getManagedServiceByPriceId(priceId)
    if (!service) continue

    const alreadyDone = service.trackIntakeBySubmission
      ? (sentForms ?? []).some(
          (f) =>
            f.account_id === accountId &&
            (f.context as { price_id?: string } | null)?.price_id === priceId &&
            // A form sent for an earlier, since-canceled purchase doesn't count.
            Date.parse(f.created_at) >= Date.parse(sub.created_at)
        )
      : tasks.some((t) => t.accountId === accountId && !!t.serviceKey && templateKey(t.serviceKey) === templateKey(service.key))
    if (alreadyDone) continue

    const matchingDraft = drafts.find(
      (d) => d.kind === 'managed_service_intake' && d.accountId === accountId && d.context.price_id === priceId
    )

    results.push({
      label: service.label,
      accountName: (sub.accounts as { name?: string } | null)?.name ?? 'Unknown account',
      status: matchingDraft ? 'draft' : 'not_started',
      updatedAt: matchingDraft?.updatedAt ?? null,
      href: `/dashboard/onboarding/${priceId}?account_id=${accountId}`,
    })
  }

  // A one-off project paid in dollars, still waiting for its form.
  for (const paid of paidRows ?? []) {
    const project = getPaidProjectByKey(paid.project_key)
    if (!project) continue
    const draft = drafts.find((d) => d.kind === 'service_request' && d.context.paid_project_id === paid.id)
    results.push({
      label: project.label,
      accountName: (paid.accounts as { name?: string } | null)?.name ?? 'Unknown account',
      status: draft ? 'draft' : 'not_started',
      updatedAt: draft?.updatedAt ?? null,
      href: `/dashboard/paid-project/setup/${paid.id}`,
    })
  }

  // A one-time/credit service request has no "paid but never started"
  // state the way a subscription does -- it only ever shows up here as a
  // saved draft.
  for (const draft of drafts) {
    if (draft.kind !== 'service_request') continue
    const serviceKey = typeof draft.context.service_key === 'string' ? draft.context.service_key : undefined
    const service = serviceKey ? getServiceByKey(serviceKey) : undefined
    if (!service || !serviceKey) continue

    results.push({
      label: service.label,
      accountName: draft.accountName ?? 'Unknown account',
      status: 'draft',
      updatedAt: draft.updatedAt,
      href: `/dashboard/request/${serviceKey}`,
    })
  }

  return results
}
