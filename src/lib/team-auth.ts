import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'

// Who is signed in to the TEAM workspace (our own staff), and what their role may do.
// Staff are tied to a login in the `staff` table (migration 0026). Everything here reads through
// the signed-in person's own session, so the database's row rules apply; this is not the
// all-seeing server key.

export type StaffRole = 'admin' | 'account_manager' | 'ads_manager'

export type TeamAction =
  | 'view_internal'
  | 'view_am_only_tasks'
  | 'edit_internal_work'
  | 'edit_client_status'
  | 'post_client_comment'
  | 'assign_and_set_due'
  | 'manage_forms_and_recurrence'
  | 'manage_staff_and_grants'

export const ROLE_LABEL: Record<StaffRole, string> = {
  admin: 'Admin',
  account_manager: 'Account Manager',
  ads_manager: 'Ads Manager',
}

export type TeamContext = {
  userId: string
  email: string
  displayName: string
  role: StaffRole
  // For showing or hiding buttons. The database makes the real decision either way.
  can: (action: TeamAction) => boolean
}

export const getTeamContext = cache(async (): Promise<TeamContext | null> => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data: staff } = await supabase
    .from('staff')
    .select('display_name, role, active')
    .eq('user_id', user.id)
    .maybeSingle()
  if (!staff || !staff.active) return null

  const role = staff.role as StaffRole
  const { data: perms } = await supabase
    .from('role_permissions')
    .select('action, allowed')
    .eq('role', role)
  const allowed = new Set((perms ?? []).filter((p) => p.allowed).map((p) => p.action as string))

  return {
    userId: user.id,
    email: user.email ?? '',
    displayName: staff.display_name as string,
    role,
    can: (action) => role === 'admin' || allowed.has(action),
  }
})
