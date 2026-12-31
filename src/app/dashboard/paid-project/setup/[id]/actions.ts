'use server'

import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getPaidProjectByKey } from '@/lib/service-catalog'
import { getClientForm } from '@/lib/forms-data'
import { toIntake } from '@/lib/forms'
import { formatIntakeSummary, formatValue } from '@/lib/intake-summary'
import { attachIntakeFile, collectAnswers, createIntakeProject, formFiles } from '@/lib/project-intake'
import { getPaidProject, claimPaidProject, releasePaidProject, completePaidProject } from '@/lib/paid-projects'
import {
  recordIntakeSubmission,
  markIntakeSubmissionSynced,
  formDataToPlainObject,
} from '@/lib/intake-submissions'
import { deleteFormDraft } from '@/lib/form-drafts'
import { notifyAdmins, notifyIntakeFailed } from '@/lib/admin-notify'

// The form for a one-off project that is already paid for. Creates the project for the team, with the
// answers as its first internal note. No credits are involved.
export async function submitPaidProject(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const rowId = String(formData.get('paid_project_id') || '').trim()
  const row = rowId ? await getPaidProject(rowId) : null
  if (!row) redirect('/dashboard')

  // Row rules ensure this only returns the client if it belongs to the caller's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name, agency_id, agencies(name)')
    .eq('id', row.account_id)
    .maybeSingle<{ id: string; name: string; agency_id: string; agencies: { name: string } | null }>()
  if (!account) redirect('/dashboard')

  const project = getPaidProjectByKey(row.project_key)
  if (!project) redirect('/dashboard')
  const formUrl = `/dashboard/paid-project/setup/${row.id}`

  // The questions come from the published form (or our own code), never from the browser.
  const { fields, sections } = toIntake(await getClientForm(project))

  // Already submitted, or a second click while the first is still running.
  if (!(await claimPaidProject(row.id))) redirect(formUrl)

  const agencyName = account.agencies?.name ?? ''
  const answers = collectAnswers(formData, fields)
  const paid = `$${(row.amount_cents / 100).toLocaleString('en-US')}`
  const summary = `**Paid:** ${paid} (one-off project)\n\n${formatIntakeSummary(fields, sections, answers)}`

  // Saved before anything else happens -- see lib/intake-submissions.ts.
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

  const created = await createIntakeProject({
    agencyId: account.agency_id,
    accountId: account.id,
    userId: user.id,
    title: project.label,
    serviceKey: project.key,
    clientStatusKey: 'scoping',
    creditCost: null,
    summary,
  })
  if (!created.ok) {
    await releasePaidProject(row.id)
    after(() =>
      notifyIntakeFailed({
        submissionId,
        agencyName,
        clientName: account.name,
        serviceTitle: project.label,
        reason: `The project could not be created. The agency has paid ${paid}; their form is still open.`,
        submittedBy: user.email ?? undefined,
      })
    )
    redirect(`${formUrl}?error=${encodeURIComponent('Could not submit your request. Please try again.')}`)
  }

  // The paid_projects columns are named for ClickUp; here they hold our own project id.
  await completePaidProject(row.id, { internalTaskId: created.id, clientTaskId: created.id })
  // Files sent with the form stay internal. Never fails the setup.
  for (const file of formFiles(formData, fields)) {
    await attachIntakeFile({
      agencyId: account.agency_id,
      projectId: created.id,
      file,
      uploaderName: agencyName || 'Agency',
      uploadedBy: user.id,
    })
  }

  await markIntakeSubmissionSynced(submissionId, { projectId: created.id })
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
      projectId: created.id,
    })
  )

  redirect(`/dashboard/projects/${created.id}`)
}
