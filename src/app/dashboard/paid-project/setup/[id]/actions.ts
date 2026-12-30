'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createTask, deleteTask, getListFields, linkTasks } from '@/lib/clickup'
import { getPaidProjectByKey, buildInternalTaskName, AGENCY_FIELD_ID } from '@/lib/service-catalog'
import { formatIntakeSummary, formatValue } from '@/lib/intake-summary'
import {
  getPaidProject,
  claimPaidProject,
  releasePaidProject,
  completePaidProject,
} from '@/lib/paid-projects'
import {
  recordIntakeSubmission,
  markIntakeSubmissionSynced,
  formDataToPlainObject,
} from '@/lib/intake-submissions'
import { deleteFormDraft } from '@/lib/form-drafts'
import { notifyAdmins, notifyIntakeFailed } from '@/lib/admin-notify'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseFieldValue(formData: FormData, fieldId: string, type: string): any {
  // "labels" is multi-select -- every checked option shares one field name.
  if (type === 'labels') {
    const values = formData.getAll(`field_${fieldId}`).map(String)
    return values.length > 0 ? values : undefined
  }
  const raw = formData.get(`field_${fieldId}`)
  if (type === 'checkbox') return raw === 'on'
  if (raw === null || raw === '') return undefined
  if (type === 'number') return Number(raw)
  if (type === 'date') return new Date(String(raw)).getTime()
  return String(raw)
}

// The form for a one-off project that is already paid for. Creates the team's
// task and the client's task and links them, like a credit project. No credits
// are involved. The answers go in the team task's description, because the
// form's questions belong to a different ClickUp list.
export async function submitPaidProject(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const rowId = String(formData.get('paid_project_id') || '').trim()
  const row = rowId ? await getPaidProject(rowId) : null
  if (!row) redirect('/dashboard')

  // RLS ensures this only returns the account if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name, agency_id, clickup_list_id, clickup_profile_task_id, agencies(name)')
    .eq('id', row.account_id)
    .maybeSingle<{
      id: string
      name: string
      agency_id: string
      clickup_list_id: string | null
      clickup_profile_task_id: string | null
      agencies: { name: string } | null
    }>()
  if (!account) redirect('/dashboard')

  const project = getPaidProjectByKey(row.project_key)
  if (!project) redirect('/dashboard')
  const formUrl = `/dashboard/paid-project/setup/${row.id}`
  const failed = (message: string) => `${formUrl}?error=${encodeURIComponent(message)}`
  if (!account.clickup_list_id) redirect(failed('That account is not connected to a project yet.'))

  // Field types and ids come from ClickUp again, never from the browser.
  const allFields = await getListFields(project.formListId)
  const fields = allFields.filter((f) => project.fieldIds.includes(f.id))
  // No questions means ClickUp did not answer -- don't create an empty project.
  if (fields.length === 0) redirect(failed('Could not submit your request. Please try again.'))

  // Already submitted, or a second click while the first is still running.
  if (!(await claimPaidProject(row.id))) redirect(formUrl)

  const agencyName = account.agencies?.name ?? ''
  const answers = fields
    .filter((f) => f.type !== 'attachment')
    .map((f) => ({ id: f.id, value: parseFieldValue(formData, f.id, f.type) }))
    .filter((f) => f.value !== undefined)
  const paid = `$${(row.amount_cents / 100).toLocaleString('en-US')}`
  const summary = `**Paid:** ${paid} (one-off project)\n\n${formatIntakeSummary(fields, project.sections, answers)}`

  // Captured before the first ClickUp write -- see lib/intake-submissions.ts.
  const submissionId = await recordIntakeSubmission({
    kind: 'service_request',
    agencyId: account.agency_id,
    accountId: account.id,
    userId: user.id,
    context: { service_key: project.key, paid_project_id: row.id },
    formEntries: formDataToPlainObject(formData),
    readable: fields.map((f) => ({
      question: f.name,
      answer: formatValue(f, answers.find((a) => a.id === f.id)?.value),
    })),
  })

  const giveUp = async (reason: string) => {
    await releasePaidProject(row.id)
    after(() =>
      notifyIntakeFailed({
        submissionId,
        agencyName,
        clientName: account.name,
        serviceTitle: project.label,
        reason,
        submittedBy: user.email ?? undefined,
      })
    )
  }

  const agencyField = [{ id: AGENCY_FIELD_ID, value: agencyName }]
  const internalTask = await createTask(
    project.internalListId,
    buildInternalTaskName(project.label, agencyName, account.name),
    { customFields: agencyField, markdownDescription: summary }
  )
  if (!internalTask) {
    await giveUp(`ClickUp would not create the internal task. The agency has paid ${paid}; their form is still open.`)
    redirect(failed('Could not submit your request. Please try again.'))
  }

  const clientTask = await createTask(account.clickup_list_id, project.label, {
    status: 'scoping',
    customFields: agencyField,
  })
  if (!clientTask) {
    // Removed so that trying again doesn't leave a second one behind.
    await deleteTask(internalTask.id)
    await giveUp(`ClickUp would not create the client's task. The agency has paid ${paid}; their form is still open.`)
    redirect(failed('Could not submit your request. Please try again.'))
  }

  await linkTasks(clientTask.id, internalTask.id)
  if (account.clickup_profile_task_id) {
    await linkTasks(internalTask.id, account.clickup_profile_task_id)
  }

  const taskIds = { internalTaskId: internalTask.id, clientTaskId: clientTask.id }
  await completePaidProject(row.id, taskIds)
  await markIntakeSubmissionSynced(submissionId, taskIds)
  await deleteFormDraft({ userId: user.id, kind: 'service_request', context: { paid_project_id: row.id } })
  revalidatePath('/dashboard', 'layout')

  after(() =>
    notifyAdmins({
      kind: 'paid_project',
      agencyName,
      clientName: account.name,
      serviceTitle: project.label,
      accountId: account.id,
      paid,
      requestedBy: user.email ?? undefined,
      clickupTaskId: internalTask.id,
    })
  )

  redirect(`/dashboard/projects/${clientTask.id}`)
}
