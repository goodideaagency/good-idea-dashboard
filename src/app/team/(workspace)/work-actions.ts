'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getTeamContext } from '@/lib/team-auth'
import { formatDueDate, todayInBusinessTime } from '@/lib/team-projects'
import { MAX_CHECKLIST_LINE, parseChecklistLines, parseRepeatInput } from '@/lib/work-schedule'
import { finishCycle, plainDbError, REFUSED } from '@/lib/work-cycle'

// Recurring work: checklists, repeat settings, finishing a cycle, internal tasks, templates.
// Everything goes through the signed-in person's own session, so the database rules in migration
// 0030 decide; these actions tidy the input and turn a refusal into a plain message.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/

function uuid(v: FormDataEntryValue | null): string | null {
  return typeof v === 'string' && UUID.test(v) ? v : null
}

async function requireStaff() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  return ctx
}

// A form names what it works on: a project or an internal task, never both.
// An internal task can also say which project page it was worked on from ("return_project"), so the
// monthly audit shown inside a project returns there instead of to the separate audit page.
type Target = { projectId: string; taskId: null; ret?: undefined } | { projectId: null; taskId: string; ret?: string }

function readTarget(formData: FormData): Target | null {
  const p = uuid(formData.get('project_id'))
  const t = uuid(formData.get('task_id'))
  if ((p === null) === (t === null)) return null
  if (p) return { projectId: p, taskId: null }
  return { projectId: null, taskId: t!, ret: uuid(formData.get('return_project')) ?? undefined }
}

function pathFor(t: Target): string {
  if (t.projectId) return `/team/projects/${t.projectId}`
  return t.ret ? `/team/projects/${t.ret}` : `/team/tasks/${t.taskId}`
}

function back(t: Target, opts: { error?: string; saved?: string } = {}): never {
  const q = new URLSearchParams()
  if (opts.error) q.set('error', opts.error)
  if (opts.saved) q.set('saved', opts.saved)
  revalidatePath('/team', 'layout')
  redirect(`${pathFor(t)}${q.size ? '?' + q : ''}`)
}

const plain = plainDbError

// ---------------------------------------------------------------- checklist

export async function setChecklistItemDone(formData: FormData) {
  await requireStaff()
  const target = readTarget(formData)
  if (!target) redirect('/team')
  const id = uuid(formData.get('item_id'))
  if (!id) back(target, { error: 'That checklist item was not found.' })
  const done = formData.get('done') === 'true'
  const supabase = await createClient()
  const { data, error } = await supabase.from('checklist_items').update({ done }).eq('id', id).select('id')
  if (error) back(target, { error: plain(error.message) })
  if (!data || data.length === 0) back(target, { error: REFUSED })
  back(target)
}

export async function addChecklistItem(formData: FormData) {
  await requireStaff()
  const target = readTarget(formData)
  if (!target) redirect('/team')
  const body = String(formData.get('body') ?? '').trim()
  if (!body) back(target, { error: 'Type the checklist item first.' })
  if (body.length > MAX_CHECKLIST_LINE) back(target, { error: `A checklist item can be up to ${MAX_CHECKLIST_LINE} characters.` })
  const supabase = await createClient()
  const col = target.projectId ? 'project_id' : 'task_id'
  const id = target.projectId ?? target.taskId
  const { data: last } = await supabase.from('checklist_items').select('position').eq(col, id!).order('position', { ascending: false }).limit(1)
  const position = ((last?.[0] as { position: number } | undefined)?.position ?? -1) + 1
  const { error } = await supabase.from('checklist_items').insert({ [col]: id, body, position })
  if (error) back(target, { error: plain(error.message) })
  back(target)
}

export async function deleteChecklistItem(formData: FormData) {
  await requireStaff()
  const target = readTarget(formData)
  if (!target) redirect('/team')
  const id = uuid(formData.get('item_id'))
  if (!id) back(target, { error: 'That checklist item was not found.' })
  const supabase = await createClient()
  const { data, error } = await supabase.from('checklist_items').delete().eq('id', id).select('id')
  if (error) back(target, { error: plain(error.message) })
  if (!data || data.length === 0) back(target, { error: REFUSED })
  back(target)
}

// ---------------------------------------------------------------- finishing a cycle

// Records this round in the history, clears the checklist and sets the next due date. The database
// does all of it in one step, or none of it. `expected_due` is the due date the screen showed, so a
// second click (or a teammate finishing the same round) is caught instead of counted twice.
export async function completeCycle(formData: FormData) {
  await requireStaff()
  const target = readTarget(formData)
  if (!target) redirect('/team')
  const expectedRaw = String(formData.get('expected_due') ?? '')
  const result = await finishCycle(
    await createClient(),
    target,
    DATE.test(expectedRaw) ? expectedRaw : null,
    String(formData.get('report') ?? '').trim(),
    formData.get('confirm_unticked') === 'on'
  )
  if (!result.ok) back(target, { error: result.error })
  back(target, { saved: (result as { message: string }).message })
}

// ---------------------------------------------------------------- repeat settings (admin only)

export async function saveRecurrence(formData: FormData) {
  await requireStaff()
  const target = readTarget(formData)
  if (!target) redirect('/team')
  const parsed = parseRepeatInput({
    kind: formData.get('kind'),
    interval: formData.get('interval'),
    anchor: formData.get('anchor'),
  })
  if (!parsed.ok) back(target, { error: parsed.error })
  const p = parsed as { kind: string; interval: number | null; anchor: string }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('set_work_recurrence', {
    p_project: target.projectId,
    p_task: target.taskId,
    p_kind: p.kind,
    p_interval: p.interval,
    p_anchor: p.anchor,
  })
  if (error) back(target, { error: plain(error.message) })
  back(target, { saved: `Repeat saved. Next due ${formatDueDate(data as string, todayInBusinessTime())}.` })
}

export async function stopRecurrence(formData: FormData) {
  await requireStaff()
  const target = readTarget(formData)
  if (!target) redirect('/team')
  const supabase = await createClient()
  const { error } = await supabase.rpc('clear_work_recurrence', { p_project: target.projectId, p_task: target.taskId })
  if (error) back(target, { error: plain(error.message) })
  back(target, { saved: 'This no longer repeats. Its history is kept.' })
}

// ---------------------------------------------------------------- internal tasks

export async function setTaskStatus(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('task_id'))
  const status = uuid(formData.get('status_id'))
  if (!id) redirect('/team/tasks')
  const target: Target = { projectId: null, taskId: id, ret: uuid(formData.get('return_project')) ?? undefined }
  if (!status) back(target, { error: 'Pick a status.' })
  const supabase = await createClient()

  // Choosing "Complete" on a repeating task finishes the round, the same as the Finish button.
  const [{ data: picked }, { data: repeat }, { data: task }] = await Promise.all([
    supabase.from('status_definitions').select('key').eq('id', status).eq('kind', 'internal').maybeSingle(),
    supabase.from('work_recurrence').select('active').eq('task_id', id).maybeSingle(),
    supabase.from('internal_tasks').select('due_date, status_id').eq('id', id).maybeSingle(),
  ])
  if ((picked as { key: string } | null)?.key === 'complete' && (repeat as { active: boolean } | null)?.active) {
    if ((task as { status_id: string } | null)?.status_id === status) back(target)
    const result = await finishCycle(supabase, { projectId: null, taskId: id }, (task as { due_date: string | null } | null)?.due_date ?? null, '', false)
    if (!result.ok) back(target, { error: result.error })
    back(target, { saved: (result as { message: string }).message })
  }
  const { data, error } = await supabase.from('internal_tasks').update({ status_id: status }).eq('id', id).select('id')
  if (error) back(target, { error: plain(error.message) })
  if (!data || data.length === 0) back(target, { error: REFUSED })
  back(target, { saved: 'Status updated.' })
}

export async function setTaskDueDate(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('task_id'))
  if (!id) redirect('/team/tasks')
  const target: Target = { projectId: null, taskId: id }
  const raw = String(formData.get('due') ?? '')
  if (raw !== '' && !DATE.test(raw)) back(target, { error: 'That is not a valid date.' })
  const supabase = await createClient()
  const { data, error } = await supabase.from('internal_tasks').update({ due_date: raw === '' ? null : raw }).eq('id', id).select('id')
  if (error) back(target, { error: plain(error.message) })
  if (!data || data.length === 0) back(target, { error: REFUSED })
  back(target, { saved: 'Due date updated.' })
}

export async function setTaskAssignee(formData: FormData) {
  await requireStaff()
  const id = uuid(formData.get('task_id'))
  if (!id) redirect('/team/tasks')
  const target: Target = { projectId: null, taskId: id }
  const raw = formData.get('assignee_id')
  const who = raw === '' || raw === null ? null : uuid(raw)
  if (raw && !who) back(target, { error: 'Pick a team member.' })
  const supabase = await createClient()
  const { data, error } = await supabase.from('internal_tasks').update({ assignee_user_id: who }).eq('id', id).select('id')
  if (error) back(target, { error: plain(error.message) })
  if (!data || data.length === 0) back(target, { error: REFUSED })
  back(target, { saved: 'Assignee updated.' })
}

export async function createInternalTask(formData: FormData) {
  await requireStaff()
  const fail = (msg: string): never => redirect('/team/tasks?error=' + encodeURIComponent(msg))
  const accountId = uuid(formData.get('account_id'))
  const title = String(formData.get('title') ?? '').trim()
  const audience = formData.get('audience') === 'all_staff' ? 'all_staff' : 'account_manager_up'
  const rawDue = String(formData.get('due') ?? '')
  if (!accountId) fail('Pick a client.')
  if (!title) fail('A task needs a title.')
  if (title.length > 200) fail('That title is too long (200 characters at most).')
  if (rawDue !== '' && !DATE.test(rawDue)) fail('That is not a valid date.')

  const supabase = await createClient()
  const { data: accounts } = await supabase.rpc('team_visible_accounts')
  const account = ((accounts ?? []) as { id: string; agency_id: string }[]).find((a) => a.id === accountId)
  if (!account) fail('You do not have access to that client.')
  const { data: statuses } = await supabase.from('status_definitions').select('id').eq('kind', 'internal').eq('key', 'to_do').maybeSingle()
  if (!statuses) fail('The “To do” status is missing. Ask an admin.')

  const { data, error } = await supabase
    .from('internal_tasks')
    .insert({
      agency_id: account!.agency_id,
      account_id: accountId,
      title,
      audience,
      status_id: (statuses as { id: string }).id,
      due_date: rawDue === '' ? null : rawDue,
    })
    .select('id')
    .single()
  if (error || !data) fail(error ? plain(error.message) : 'Could not create the task.')
  revalidatePath('/team', 'layout')
  redirect(`/team/tasks/${(data as { id: string }).id}?saved=${encodeURIComponent('Task created.')}`)
}

// ---------------------------------------------------------------- templates (admin only)

export async function saveTemplate(formData: FormData) {
  await requireStaff()
  const fail = (msg: string): never => redirect('/team/templates?error=' + encodeURIComponent(msg))
  const service = String(formData.get('service_key') ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  const kind = formData.get('kind') === 'audit' ? 'audit' : 'work'
  if (!service) fail('Enter the service this is for, for example white-label-ppc.')
  if (service.length > 80) fail('That service name is too long.')
  // 'once' is a checklist with no repeat (one-time services).
  const once = formData.get('cadence_kind') === 'once'
  if (once && kind !== 'work') fail('An audit has to repeat.')
  const repeat = once
    ? ({ ok: true, kind: 'once', interval: null } as const)
    : parseRepeatInput({ kind: formData.get('cadence_kind'), interval: formData.get('interval_days'), anchor: '2000-01-03' })
  if (!repeat.ok) fail(repeat.error)
  const lines = parseChecklistLines(String(formData.get('items') ?? ''))
  if (!lines.ok) fail(lines.error)
  const title = String(formData.get('title') ?? '').trim()
  if (title.length > 200) fail('That title is too long (200 characters at most).')
  const r = repeat as { kind: string; interval: number | null }
  const items = (lines as { items: string[] }).items

  const supabase = await createClient()
  const { error: upErr } = await supabase.from('service_work_templates').upsert(
    {
      service_key: service,
      kind,
      cadence_kind: r.kind,
      interval_days: r.interval,
      title: title || null,
      active: formData.get('active') === 'on',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'service_key,kind' }
  )
  if (upErr) fail(plain(upErr.message))

  // Add the new lines first, then remove the old ones, so a failure never leaves the checklist empty.
  const { data: old } = await supabase.from('service_template_items').select('id').eq('service_key', service).eq('kind', kind)
  if (items.length > 0) {
    const { error: insErr } = await supabase
      .from('service_template_items')
      .insert(items.map((body, position) => ({ service_key: service, kind, position, body })))
    if (insErr) fail(plain(insErr.message))
  }
  const oldIds = ((old ?? []) as { id: string }[]).map((o) => o.id)
  if (oldIds.length > 0) {
    const { error: delErr } = await supabase.from('service_template_items').delete().in('id', oldIds)
    if (delErr) fail(plain(delErr.message))
  }
  revalidatePath('/team/templates')
  redirect('/team/templates?saved=' + encodeURIComponent('Template saved. It applies to new projects and to the next round of existing ones.'))
}

export async function deleteTemplate(formData: FormData) {
  await requireStaff()
  const service = String(formData.get('service_key') ?? '')
  const kind = formData.get('kind') === 'audit' ? 'audit' : 'work'
  const supabase = await createClient()
  const { data, error } = await supabase.from('service_work_templates').delete().eq('service_key', service).eq('kind', kind).select('service_key')
  if (error) redirect('/team/templates?error=' + encodeURIComponent(plain(error.message)))
  if (!data || data.length === 0) redirect('/team/templates?error=' + encodeURIComponent(REFUSED))
  revalidatePath('/team/templates')
  redirect('/team/templates?saved=' + encodeURIComponent('Template removed. Projects keep their current checklists.'))
}
