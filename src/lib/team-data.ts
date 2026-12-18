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

