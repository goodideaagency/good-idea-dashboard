'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  createTask,
  createTaskFromTemplate,
  getListFields,
  linkTasks,
  setTaskCustomField,
  updateTaskMarkdownDescription,
} from '@/lib/clickup'
import { getManagedServiceByPriceId, buildInternalTaskName, AGENCY_FIELD_ID } from '@/lib/service-catalog'
import { formatIntakeSummary, formatValue } from '@/lib/intake-summary'
import {
  recordIntakeSubmission,
  markIntakeSubmissionSynced,
  formDataToPlainObject,
} from '@/lib/intake-submissions'
import { deleteFormDraft } from '@/lib/form-drafts'
import { notifyAdmins, notifyIntakeFailed } from '@/lib/admin-notify'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseFieldValue(formData: FormData, fieldId: string, type: string): any {
  // "labels" is multi-select -- every checked option shares one field name,
  // so it's collected as a list instead of a single value.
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

// Completes setup for a just-purchased managed service: creates the
// client-facing task (status "ongoing", matching the existing Ongoing
// Services card convention) and the paired internal task (intake answers as
// Custom Fields, in the service's Recurring Services List), then links them
// -- same linked-pair pattern as one-time service requests.
export async function submitManagedServiceIntake(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const priceId = String(formData.get('price_id') || '').trim()
  const accountId = String(formData.get('account_id') || '').trim()
  const service = getManagedServiceByPriceId(priceId)
  if (!service || !accountId) redirect('/dashboard')

  // RLS ensures this only returns the account if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name, agency_id, clickup_list_id, clickup_profile_task_id, agencies(name)')
    .eq('id', accountId)
    .maybeSingle<{
      id: string
      name: string
      agency_id: string
      clickup_list_id: string | null
      clickup_profile_task_id: string | null
      agencies: { name: string } | null
    }>()
  if (!account?.clickup_list_id) {
    redirect(
      `/dashboard/onboarding/${priceId}?account_id=${accountId}&error=` +
        encodeURIComponent('That account is not connected to a project yet.')
    )
  }

  // Re-fetch the field schema server-side -- never trust field types/ids from
  // the client. Restricted to this service's allow-listed fields (see
  // service-catalog.ts) since ClickUp doesn't cleanly scope fields to one List.
  const allFields = await getListFields(service.internalListId)
  const fields = allFields.filter((f) => service.fieldIds.includes(f.id))
  // Attachment-type custom fields render as a file input (see
  // ServiceFormFields) but aren't wired up to ClickUp's attachment API here --
  // no service currently lists one, so this just guards against a future
  // File object being sent as a plain field value.
  const customFields = fields
    .filter((f) => f.type !== 'attachment')
    .map((f) => ({ id: f.id, value: parseFieldValue(formData, f.id, f.type) }))
    .filter((f) => f.value !== undefined)

  const agencyName = account.agencies?.name ?? ''
  customFields.push({ id: AGENCY_FIELD_ID, value: agencyName })

  // A readable, grouped writeup of the answers -- this becomes the task's
  // description so the team sees a clean summary up top instead of having to
  // piece it together from ClickUp's cramped, truncated Custom Fields sidebar.
  const summary = formatIntakeSummary(fields, service.sections, customFields)

  // Captured before the first ClickUp write -- see lib/intake-submissions.ts.
  // A real client lost a full intake this way when an expired session
  // bounced their submission before anything was ever persisted anywhere.
  const submissionId = await recordIntakeSubmission({
    kind: 'managed_service_intake',
    agencyId: account.agency_id,
    accountId: account.id,
    userId: user.id,
    context: { price_id: priceId },
    formEntries: formDataToPlainObject(formData),
    readable: fields.map((f) => ({
      question: f.name,
      answer: formatValue(f, customFields.find((cf) => cf.id === f.id)?.value),
    })),
  })

  const internalTaskName = buildInternalTaskName(service.label, agencyName, account.name)
  const internalTask = service.templateId
    ? await createTaskFromTemplate(service.internalListId, service.templateId, internalTaskName)
    : await createTask(service.internalListId, internalTaskName, {
        customFields,
        markdownDescription: summary,
      })

  // Template-based creation ignores custom_fields/description in the create
  // call, so set each afterward.
  if (service.templateId && internalTask) {
    for (const cf of customFields) {
      await setTaskCustomField(internalTask.id, cf.id, cf.value)
    }
    await updateTaskMarkdownDescription(internalTask.id, summary)
  }

  // Setup carries on without the internal task, so our team would have no task
  // to work from. Say so now; the agency's answers are saved in Intake Recovery.
  if (!internalTask) {
    after(() =>
      notifyIntakeFailed({
        submissionId,
        agencyName,
        clientName: account.name,
        serviceTitle: service.label,
        reason: 'ClickUp would not create the internal task, so there is nothing for the team to work from yet.',
        submittedBy: user.email ?? undefined,
      })
    )
  }

  const clientTask = await createTask(account.clickup_list_id, service.clientTaskName, {
    status: 'ongoing',
    customFields: [{ id: AGENCY_FIELD_ID, value: agencyName }],
  })

  if (!clientTask) {
    after(() =>
      notifyIntakeFailed({
        submissionId,
        agencyName,
        clientName: account.name,
        serviceTitle: service.label,
        reason: "ClickUp would not create the client's task, so setup did not finish.",
        submittedBy: user.email ?? undefined,
      })
    )
    redirect(
      `/dashboard/onboarding/${priceId}?account_id=${accountId}&error=` +
        encodeURIComponent('Could not finish setup. Please try again.')
    )
  }

  if (internalTask) {
    await linkTasks(clientTask.id, internalTask.id)
    // So the team can jump straight to this client's contact info/files from
    // the internal task instead of searching for the right Client Profile.
    if (account.clickup_profile_task_id) {
      await linkTasks(internalTask.id, account.clickup_profile_task_id)
    }
  }

  await markIntakeSubmissionSynced(submissionId, {
    internalTaskId: internalTask?.id ?? null,
    clientTaskId: clientTask.id,
  })
  await deleteFormDraft({ userId: user.id, kind: 'managed_service_intake', context: { price_id: priceId } })

  // Tell our team. Runs after the response, and can never fail the setup.
  after(() =>
    notifyAdmins({
      kind: 'service_added',
      agencyName,
      clientName: account.name,
      serviceTitle: service.label,
      accountId: account.id,
      requestedBy: user.email ?? undefined,
      clickupTaskId: internalTask?.id ?? null,
    })
  )

  redirect(`/dashboard/projects/${clientTask.id}`)
}
