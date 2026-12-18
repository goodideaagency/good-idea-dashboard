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
