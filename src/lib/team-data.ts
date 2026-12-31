import type { Answer } from './intake-summary'
import { createClient } from '@/lib/supabase/server'
import type { StatusDef, TeamProject } from '@/lib/team-projects'

// Reads for the team screens. Each goes through the signed-in person's own session and the
// database functions from migration 0027, so a person only ever gets what their grants allow.

export type VisibleAgency = { id: string; name: string; archived: boolean; created_at: string }
export type VisibleAccount = {
  id: string
  agency_id: string
  name: string
  website: string | null
  archived: boolean
}
export type StaffMember = { user_id: string; display_name: string; role: string }

export async function listTeamProjects(): Promise<TeamProject[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('team_project_list')
  if (error) throw new Error(`Could not load projects: ${error.message}`)
  return ((data ?? []) as TeamProject[]).map(normalize)
}

export async function getTeamProject(id: string): Promise<TeamProject | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('team_project_list', { p_project: id })
  if (error) throw new Error(`Could not load the project: ${error.message}`)
  const row = ((data ?? []) as TeamProject[])[0]
  return row ? normalize(row) : null
}

// The database returns the assignee list as JSON; make sure it is always an array.
function normalize(p: TeamProject): TeamProject {
  return { ...p, internal_assignees: Array.isArray(p.internal_assignees) ? p.internal_assignees : [] }
}

export async function listStatuses(kind: 'client' | 'internal'): Promise<StatusDef[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('status_definitions')
    .select('id, kind, key, label, sort_order, color, is_done, active')
    .eq('kind', kind)
    .eq('active', true)
    .order('sort_order')
  if (error) throw new Error(`Could not load statuses: ${error.message}`)
  return (data ?? []) as StatusDef[]
}

export async function listVisibleAgencies(): Promise<VisibleAgency[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('team_visible_agencies')
  if (error) throw new Error(`Could not load agencies: ${error.message}`)
  return ((data ?? []) as VisibleAgency[]).sort((a, b) => a.name.localeCompare(b.name))
}

export async function listVisibleAccounts(): Promise<VisibleAccount[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('team_visible_accounts')
  if (error) throw new Error(`Could not load clients: ${error.message}`)
  return ((data ?? []) as VisibleAccount[]).sort((a, b) => a.name.localeCompare(b.name))
}

export async function listStaffDirectory(): Promise<StaffMember[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('team_staff_directory')
  if (error) throw new Error(`Could not load the team list: ${error.message}`)
  return ((data ?? []) as StaffMember[]).sort((a, b) => a.display_name.localeCompare(b.display_name))
}

// ---- conversations and files (migration 0028) ----

export type CommentItem = {
  id: string
  author_kind: 'staff' | 'agency'
  author_label: string
  author_role_title: string | null
  masked_as: string | null // staff only: who the agency is shown instead
  body: string
  created_at: string
  edited_at: string | null
  edit_count: number | null // staff only; agencies only learn that it was edited
  deleted: boolean
  is_mine: boolean
}

export type NoteItem = {
  id: string
  author_label: string
  author_role_title: string | null
  body: string
  created_at: string
  edited_at: string | null
  edit_count: number | null
  deleted: boolean
  is_mine: boolean
}

export type FileRow = {
  id: string
  project_id: string
  visibility: 'client' | 'internal'
  comment_id: string | null
  note_id: string | null
  file_name: string
  size_bytes: number
  content_type: string
  uploader_name: string
  uploaded_at: string
  status: 'pending' | 'ready'
}

export type HistoryEntry = { body: string; edited_by_name: string; edited_at: string }

export async function listComments(projectId: string): Promise<CommentItem[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('project_comment_feed', { p_project: projectId })
  if (error) throw new Error(`Could not load comments: ${error.message}`)
  return (data ?? []) as CommentItem[]
}

// The notes are internal. A role that may not see them gets an empty list, not an error.
export async function listNotes(projectId: string): Promise<NoteItem[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('project_note_feed', { p_project: projectId })
  if (error) {
    if (error.code === '42501') return []
    throw new Error(`Could not load notes: ${error.message}`)
  }
  return (data ?? []) as NoteItem[]
}

// Only files that finished uploading. Row rules already hide internal files from anyone who may not see them.
export async function listProjectFiles(projectId: string): Promise<FileRow[]> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('project_files')
    .select('id, project_id, visibility, comment_id, note_id, file_name, size_bytes, content_type, uploader_name, uploaded_at, status')
    .eq('project_id', projectId)
    .eq('status', 'ready')
    .order('uploaded_at')
  if (error) throw new Error(`Could not load files: ${error.message}`)
  return (data ?? []) as FileRow[]
}

export async function getHistory(kind: 'comment' | 'note', id: string): Promise<HistoryEntry[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('content_history', { p_kind: kind, p_id: id })
  if (error) return []
  return (data ?? []) as HistoryEntry[]
}


// ---- recurring work, checklists and internal tasks (migration 0030) ----

export type ChecklistItem = {
  id: string
  position: number
  body: string
  done: boolean
  done_by_name: string | null
  done_at: string | null
}

export type RecurrenceInfo = {
  cadence_kind: 'weekly' | 'monthly' | 'every_n_days'
  interval_days: number | null
  anchor_date: string
  active: boolean
}

export type CycleRecord = {
  id: string
  cycle_number: number
  due_date: string | null
  completed_on: string
  completed_at: string
  completed_by_name: string
  late_days: number
  checklist: { text: string; done: boolean; done_by: string | null; done_at: string | null }[]
  report: string | null
  skipped_dates: string[]
  skipped_count: number
}

export type InternalTask = {
  id: string
  agency_id: string
  account_id: string
  project_id: string | null
  title: string
  audience: 'account_manager_up' | 'all_staff'
  origin: 'manual' | 'audit'
  origin_service_key: string | null
  status_id: string
  due_date: string | null
  assignee_user_id: string | null
  created_at: string
}

export type WorkTarget = { projectId: string } | { taskId: string }

function targetColumn(t: WorkTarget): [string, string] {
  return 'projectId' in t ? ['project_id', t.projectId] : ['task_id', t.taskId]
}

export async function listChecklist(t: WorkTarget): Promise<ChecklistItem[]> {
  const supabase = await createClient()
  const [col, id] = targetColumn(t)
  const { data, error } = await supabase
    .from('checklist_items')
    .select('id, position, body, done, done_by_name, done_at')
    .eq(col, id)
    .order('position')
    .order('created_at')
  if (error) {
    if (error.code === '42501') return []
    throw new Error(`Could not load the checklist: ${error.message}`)
  }
  return (data ?? []) as ChecklistItem[]
}

export async function getRecurrence(t: WorkTarget): Promise<RecurrenceInfo | null> {
  const supabase = await createClient()
  const [col, id] = targetColumn(t)
  const { data, error } = await supabase
    .from('work_recurrence')
    .select('cadence_kind, interval_days, anchor_date, active')
    .eq(col, id)
    .maybeSingle()
  if (error) {
    if (error.code === '42501') return null
    throw new Error(`Could not load the repeat settings: ${error.message}`)
  }
  return (data as RecurrenceInfo | null) ?? null
}

export async function listCycles(t: WorkTarget): Promise<CycleRecord[]> {
  const supabase = await createClient()
  const [col, id] = targetColumn(t)
  const { data, error } = await supabase
    .from('work_cycles')
    .select('id, cycle_number, due_date, completed_on, completed_at, completed_by_name, late_days, checklist, report, skipped_dates, skipped_count')
    .eq(col, id)
    .order('cycle_number', { ascending: false })
  if (error) {
    if (error.code === '42501') return []
    throw new Error(`Could not load the history: ${error.message}`)
  }
  return (data ?? []) as CycleRecord[]
}

const TASK_COLUMNS =
  'id, agency_id, account_id, project_id, title, audience, origin, origin_service_key, status_id, due_date, assignee_user_id, created_at'

export async function listInternalTasks(): Promise<InternalTask[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('internal_tasks').select(TASK_COLUMNS).order('due_date', { ascending: true, nullsFirst: false })
  if (error) {
    if (error.code === '42501') return []
    throw new Error(`Could not load tasks: ${error.message}`)
  }
  return (data ?? []) as InternalTask[]
}

export async function getInternalTask(id: string): Promise<InternalTask | null> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('internal_tasks').select(TASK_COLUMNS).eq('id', id).maybeSingle()
  if (error) {
    if (error.code === '42501') return null
    throw new Error(`Could not load the task: ${error.message}`)
  }
  return (data as InternalTask | null) ?? null
}

export type WorkTemplate = {
  service_key: string
  kind: 'work' | 'audit'
  cadence_kind: 'weekly' | 'monthly' | 'every_n_days' | 'once' // once = checklist only, no repeat
  interval_days: number | null
  title: string | null
  active: boolean
  items: string[]
}

export async function listWorkTemplates(): Promise<WorkTemplate[]> {
  const supabase = await createClient()
  const [t, i] = await Promise.all([
    supabase.from('service_work_templates').select('service_key, kind, cadence_kind, interval_days, title, active').order('service_key').order('kind'),
    supabase.from('service_template_items').select('service_key, kind, position, body').order('position'),
  ])
  if (t.error) {
    if (t.error.code === '42501') return []
    throw new Error(`Could not load templates: ${t.error.message}`)
  }
  const items = (i.data ?? []) as { service_key: string; kind: string; position: number; body: string }[]
  return ((t.data ?? []) as Omit<WorkTemplate, 'items'>[]).map((row) => ({
    ...row,
    items: items.filter((x) => x.service_key === row.service_key && x.kind === row.kind).map((x) => x.body),
  }))
}

// Keyed by the internal status the task or project currently has, to find "Complete" and "In Progress".
export async function listInternalStatusKeys(): Promise<Record<string, string>> {
  const supabase = await createClient()
  const { data } = await supabase.from('status_definitions').select('id, key').eq('kind', 'internal')
  return Object.fromEntries(((data ?? []) as { id: string; key: string }[]).map((s) => [s.id, s.key]))
}

// The submitted form's answers. Row rules give them only to people who can see the project.
export async function getProjectAnswers(projectId: string): Promise<Answer[]> {
  const supabase = await createClient()
  const { data, error } = await supabase.from('project_intake').select('answers').eq('project_id', projectId).maybeSingle()
  if (error) throw new Error(`Could not load the form answers: ${error.message}`)
  return (data?.answers as Answer[] | undefined) ?? []
}

// ---- account profile (migration 0046) ----

export type AccountProfile = { name: string; website: string | null; logo_url: string | null }
export type AccountProfileFile = { id: string; file_name: string; size_bytes: number; uploaded_at: string }

// Name, website, logo and files of one account, or null when this person may not see it.
export async function getAccountProfile(accountId: string): Promise<{ profile: AccountProfile; files: AccountProfileFile[] } | null> {
  const supabase = await createClient()
  const [{ data: rows, error }, { data: files, error: filesError }] = await Promise.all([
    supabase.rpc('team_account_profile', { p_account: accountId }),
    supabase.from('account_files').select('id, file_name, size_bytes, uploaded_at').eq('account_id', accountId).eq('status', 'ready').order('uploaded_at', { ascending: false }),
  ])
  if (error) throw new Error(`Could not load the account: ${error.message}`)
  if (filesError) throw new Error(`Could not load the account files: ${filesError.message}`)
  const profile = ((rows ?? []) as AccountProfile[])[0]
  return profile ? { profile, files: (files ?? []) as AccountProfileFile[] } : null
}
