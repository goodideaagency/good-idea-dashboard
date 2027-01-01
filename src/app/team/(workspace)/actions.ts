'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getTeamContext } from '@/lib/team-auth'
import { finishCycle } from '@/lib/work-cycle'
import { notifyAgency } from '@/lib/project-notify'
import { sendTeamEmailsSoon } from '@/lib/team-emails'

// Every change here goes through the signed-in person's own session, so the database rules
// (migrations 0026 and 0027) decide whether it is allowed. These actions only tidy the input
// and turn a refusal into a plain message. They never use the server's all-seeing key.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/

function uuid(v: FormDataEntryValue | null): string | null {
  return typeof v === 'string' && UUID.test(v) ? v : null
}

// '' means "clear it". Anything that is not a real date is treated as a mistake (undefined).
function dateOrNull(v: FormDataEntryValue | null): string | null | undefined {
  if (typeof v !== 'string' || v === '') return null
  if (!DATE.test(v)) return undefined
  const d = new Date(v + 'T00:00:00Z')
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v
}

async function requireStaff() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  return ctx
}

function backToProject(projectId: string, opts: { error?: string; saved?: string } = {}): never {
  const q = new URLSearchParams()
  if (opts.error) q.set('error', opts.error)
  if (opts.saved) q.set('saved', opts.saved)
  revalidatePath('/team', 'layout')
  redirect(`/team/projects/${projectId}${q.size ? '?' + q : ''}`)
}

const REFUSED = 'That change is not allowed for your role or access.'

// Run one update on a project row. RLS hides rows you cannot touch (zero rows changed, no
// error), the guard trigger raises a readable message for fields your role cannot change.
async function updateProject(
  projectId: string,
  patch: Record<string, unknown>,
  saved: string,
  afterSaved?: () => Promise<void>
): Promise<never> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('projects').update(patch).eq('id', projectId).select('id')
  if (error) backToProject(projectId, { error: error.message })
  if (!data || data.length === 0) backToProject(projectId, { error: REFUSED })
  // Only after the change really happened: tell the agency (never blocks or undoes the change).
  if (afterSaved) await afterSaved()
  backToProject(projectId, { saved })
}

async function updateInternal(projectId: string, patch: Record<string, unknown>, saved: string): Promise<never> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_internal')
    .update(patch)
    .eq('project_id', projectId)
    .select('project_id')
  if (error) backToProject(projectId, { error: error.message })
  if (!data || data.length === 0) backToProject(projectId, { error: REFUSED })
  backToProject(projectId, { saved })
}

export async function setClientStatus(formData: FormData) {
  const ctx = await requireStaff()
  const id = uuid(formData.get('project_id'))
  const status = uuid(formData.get('status_id'))
  if (!id) redirect('/team')
  if (!status) backToProject(id, { error: 'Pick a status.' })
  const supabase = await createClient()
  const [{ data: picked }, { data: before }] = await Promise.all([
    supabase.from('status_definitions').select('label').eq('id', status).eq('kind', 'client').maybeSingle(),
    supabase.from('projects').select('client_status_id').eq('id', id).maybeSingle(),
  ])
  // Choosing what is already set is not news for the client.
  const same = before?.client_status_id === status
  await updateProject(id, { client_status_id: status }, 'Client status updated.', async () => {
    if (picked?.label && !same) await notifyAgency(id, { kind: 'status', actor: ctx.displayName, statusLabel: picked.label as string })
  })
}

export async function setInternalStatus(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('project_id'))
  const status = uuid(formData.get('status_id'))
  if (!id) redirect('/team')
  if (!status) backToProject(id, { error: 'Pick a status.' })

  // Choosing "Complete" on a repeating project finishes the round (history, fresh checklist, next
  // due date) instead of just changing a label, so it does exactly what the Finish button does.
  const supabase = await createClient()
  const [{ data: picked }, { data: repeat }, { data: internal }] = await Promise.all([
    supabase.from('status_definitions').select('key').eq('id', status).eq('kind', 'internal').maybeSingle(),
    supabase.from('work_recurrence').select('active').eq('project_id', id).maybeSingle(),
    supabase.from('project_internal').select('internal_due_date, internal_status_id, sync_status').eq('project_id', id).maybeSingle(),
  ])
  if ((picked as { key: string } | null)?.key === 'complete' && (repeat as { active: boolean } | null)?.active) {
    if ((internal as { internal_status_id: string } | null)?.internal_status_id === status) backToProject(id, {})
    const result = await finishCycle(
      supabase,
      { projectId: id, taskId: null },
      (internal as { internal_due_date: string | null } | null)?.internal_due_date ?? null,
      '',
      false
    )
    if (!result.ok) backToProject(id, { error: result.error })
    backToProject(id, { saved: (result as { message: string }).message })
  }

  const { data: changed, error: upErr } = await supabase
    .from('project_internal')
    .update({ internal_status_id: status })
    .eq('project_id', id)
    .select('project_id')
  if (upErr) backToProject(id, { error: upErr.message })
  if (!changed || changed.length === 0) backToProject(id, { error: REFUSED })

  // Sync status (decision 0012): when it is switched on, the client status follows the internal
  // one. Scheduled and Complete never carry over, and an Ongoing service stays Ongoing.
  const key = (picked as { key: string } | null)?.key
  let message = 'Internal status updated.'
  if (key && (internal as { sync_status: boolean } | null)?.sync_status && ['scoping', 'to_do', 'in_progress', 'reviewing'].includes(key)) {
    const [{ data: current }, { data: target }] = await Promise.all([
      supabase.from('projects').select('client_status_id').eq('id', id).maybeSingle(),
      supabase.from('status_definitions').select('id, label').eq('kind', 'client').eq('key', key).maybeSingle(),
    ])
    const { data: currentDef } = current
      ? await supabase.from('status_definitions').select('key').eq('id', (current as { client_status_id: string }).client_status_id).maybeSingle()
      : { data: null }
    const currentKey = (currentDef as { key: string } | null)?.key
    if (target && currentKey && currentKey !== 'ongoing' && currentKey !== 'complete' && currentKey !== key) {
      const { data: moved } = await supabase.from('projects').update({ client_status_id: (target as { id: string }).id }).eq('id', id).select('id')
      if (moved && moved.length > 0) {
        message = 'Internal status updated, and the client status followed (Sync status is on).'
        await notifyAgency(id, { kind: 'status', actor: (await requireStaff()).displayName, statusLabel: (target as { label: string }).label })
      }
    }
  }
  backToProject(id, { saved: message })
}

export async function setSyncStatus(formData: FormData) {
  const ctx = await requireStaff()
  const id = uuid(formData.get('project_id'))
  if (!id) redirect('/team')
  if (!ctx.can('assign_and_set_due')) backToProject(id, { error: REFUSED })
  const on = formData.get('sync') === 'on'
  await updateInternal(id, { sync_status: on }, on ? 'Sync status is on.' : 'Sync status is off.')
}

export async function setClientDueDate(formData: FormData) {
  const ctx = await requireStaff()
  const id = uuid(formData.get('project_id'))
  if (!id) redirect('/team')
  const due = dateOrNull(formData.get('due'))
  if (due === undefined) backToProject(id, { error: 'That is not a valid date.' })
  const { data: before } = await (await createClient()).from('projects').select('client_due_date').eq('id', id).maybeSingle()
  const same = (before?.client_due_date ?? null) === due
  await updateProject(id, { client_due_date: due }, 'Client due date updated.', async () => {
    if (!same) await notifyAgency(id, { kind: 'due_date', actor: ctx.displayName, dueDate: due })
  })
}

export async function setInternalDueDate(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('project_id'))
  if (!id) redirect('/team')
  const due = dateOrNull(formData.get('due'))
  if (due === undefined) backToProject(id, { error: 'That is not a valid date.' })
  await updateInternal(id, { internal_due_date: due }, 'Internal due date updated.')
}

export async function setTitle(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('project_id'))
  if (!id) redirect('/team')
  const title = String(formData.get('title') ?? '').trim()
  if (!title) backToProject(id, { error: 'A project needs a title.' })
  if (title.length > 200) backToProject(id, { error: 'That title is too long (200 characters at most).' })
  await updateProject(id, { title }, 'Title updated.')
}

// What a credit-paid project costs. The database moves the agency's balance by the difference.
export async function setCreditCost(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('project_id'))
  if (!id) redirect('/team')
  const raw = String(formData.get('credits') ?? '').trim()
  if (!/^\d{1,5}$/.test(raw)) backToProject(id, { error: 'Enter a whole number of credits.' })
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('set_project_credit_cost', { p_project: id, p_cost: Number(raw) })
  if (error) backToProject(id, { error: error.message })
  const r = data as { ok: boolean; change?: number; needed?: number; available?: number }
  if (!r.ok) backToProject(id, { error: `They only have ${r.available} credits left, and this needs ${r.needed} more.` })
  const n = Math.abs(r.change ?? 0)
  const credits = `${n} ${n === 1 ? 'credit' : 'credits'}`
  backToProject(id, { saved: !n ? 'No change.' : (r.change ?? 0) > 0 ? `${credits} taken from their balance.` : `${credits} returned to their balance.` })
}

export async function setClientAssignee(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('project_id'))
  if (!id) redirect('/team')
  const raw = formData.get('assignee_id')
  const who = raw === '' ? null : uuid(raw)
  if (raw !== '' && !who) backToProject(id, { error: 'Pick a team member.' })
  sendTeamEmailsSoon()
  await updateProject(id, { client_assignee: who }, 'Client-facing person updated.')
}

export async function setCommentsAsAssignee(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('project_id'))
  if (!id) redirect('/team')
  const on = formData.get('on') === 'true'
  await updateProject(id, { comments_as_assignee: on }, on ? 'Client comments now show the assigned person.' : 'Client comments now show who wrote them.')
}

export async function addInternalAssignee(formData: FormData) {
  const ctx = await requireStaff()
  const id = uuid(formData.get('project_id'))
  const who = uuid(formData.get('staff_id'))
  if (!id) redirect('/team')
  if (!who) backToProject(id, { error: 'Pick a team member.' })
  const supabase = await createClient()
  const { error } = await supabase
    .from('project_internal_assignees')
    .upsert({ project_id: id, staff_user_id: who, assigned_by: ctx.userId }, { onConflict: 'project_id,staff_user_id', ignoreDuplicates: true })
  if (error) backToProject(id, { error: error.message.includes('row-level security') ? REFUSED : error.message })
  sendTeamEmailsSoon()
  backToProject(id, { saved: 'Added to the internal work.' })
}

export async function removeInternalAssignee(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('project_id'))
  const who = uuid(formData.get('staff_id'))
  if (!id) redirect('/team')
  if (!who) backToProject(id, { error: 'Pick a team member.' })
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_internal_assignees')
    .delete()
    .eq('project_id', id)
    .eq('staff_user_id', who)
    .select('project_id')
  if (error) backToProject(id, { error: error.message })
  if (!data || data.length === 0) backToProject(id, { error: REFUSED })
  backToProject(id, { saved: 'Removed from the internal work.' })
}

export async function createProject(formData: FormData) {
  await requireStaff()
  const accountId = uuid(formData.get('account_id'))
  const title = String(formData.get('title') ?? '').trim()
  const service = String(formData.get('service_key') ?? '').trim()
  const statusId = uuid(formData.get('status_id'))
  const due = dateOrNull(formData.get('due'))
  const rawAssignee = formData.get('assignee_id')
  const assignee = rawAssignee === '' || rawAssignee === null ? null : uuid(rawAssignee)

  const fail = (msg: string): never => redirect('/team/projects/new?error=' + encodeURIComponent(msg))
  if (!accountId) fail('Pick a client.')
  if (!title) fail('A project needs a title.')
  if (title.length > 200) fail('That title is too long (200 characters at most).')
  if (due === undefined) fail('That is not a valid date.')
  if (rawAssignee && !assignee) fail('Pick a team member.')

  const supabase = await createClient()
  // The agency comes from the client itself, looked up through what this person may see.
  const { data: accounts, error: aErr } = await supabase.rpc('team_visible_accounts')
  if (aErr) fail(aErr.message)
  const account = ((accounts ?? []) as { id: string; agency_id: string }[]).find((a) => a.id === accountId)
  if (!account) fail('You do not have access to that client.')

  const row: Record<string, unknown> = {
    agency_id: account!.agency_id,
    account_id: accountId,
    title,
    service_key: service || null,
    client_due_date: due,
    client_assignee: assignee,
  }
  if (statusId) row.client_status_id = statusId

  const { data, error } = await supabase.from('projects').insert(row).select('id').single()
  if (error || !data) {
    fail(
      error?.message.includes('row-level security')
        ? 'Only an admin or an account manager with manage access to that client can create projects.'
        : (error?.message ?? 'Could not create the project.')
    )
  }
  sendTeamEmailsSoon()
  revalidatePath('/team', 'layout')
  redirect(`/team/projects/${data!.id}?saved=${encodeURIComponent('Project created.')}`)
}

// Who runs an agency. Admins only; the database rules on staff_grants enforce it too. The new
// person is added first and the previous one removed after, so a failure never leaves none.
export async function setAgencyAccountManager(formData: FormData) {
  const ctx = await requireStaff()
  const agencyId = uuid(formData.get('agency_id'))
  const who = uuid(formData.get('staff_id'))
  if (!agencyId || !who || ctx.role !== 'admin') redirect('/team')
  const supabase = await createClient()
  const { data: managers, error } = await supabase.from('staff').select('user_id').in('role', ['admin', 'account_manager']).eq('active', true)
  if (error || !managers?.some((m) => m.user_id === who)) redirect(`/team/agencies/${agencyId}`)

  await supabase.from('staff_grants').delete().eq('agency_id', agencyId).eq('staff_user_id', who)
  const { error: added } = await supabase.from('staff_grants').insert({ agency_id: agencyId, staff_user_id: who, level: 'manage', created_by: ctx.userId })
  if (!added) {
    const others = managers.map((m) => m.user_id).filter((id) => id !== who)
    if (others.length) await supabase.from('staff_grants').delete().eq('agency_id', agencyId).eq('level', 'manage').in('staff_user_id', others)
  }
  revalidatePath('/team', 'layout')
  redirect(`/team/agencies/${agencyId}`)
}
