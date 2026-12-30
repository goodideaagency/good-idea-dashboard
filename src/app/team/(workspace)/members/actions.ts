'use server'

// The Team page's actions. Each one checks for itself that the caller is a Super Admin (a server
// action can be called without the page). Staff and access are changed as the signed-in person, so
// the database's rules apply too; the server key is used only for the login itself.

import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isAdmin, isSuperadmin } from '@/lib/admin-auth'
import { getTeamContext } from '@/lib/team-auth'
import { listLogins } from '@/lib/team-members-data'
import { sendNotificationEmail } from '@/lib/resend'
import { renderSignInEmail, SENDER_NAME } from '@/lib/email-format'
import { MEMBER_ROLES, validateInvite, type Access, type MemberRole } from '@/lib/team-members'

export type TeamResult =
  | { ok: true; message: string; link?: string; email?: string }
  | { ok: false; error: string }

const DENIED: TeamResult = { ok: false, error: 'Only a Super Admin can change the team.' }
const FAILED: TeamResult = { ok: false, error: 'That did not save. Please try again.' }
const BANNED = '876000h' // about 100 years

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)
const isRole = (v: unknown): v is MemberRole => MEMBER_ROLES.some((r) => r.key === v)
const ids = (v: unknown) => (Array.isArray(v) ? v.filter(isId) : [])

async function superAdmin() {
  const ctx = await getTeamContext()
  return ctx && ctx.role === 'admin' && ctx.can('manage_staff_and_grants') ? ctx : null
}

async function saveAccess(userId: string, role: MemberRole, access: Access) {
  const supabase = await createClient()
  const { error } = await supabase.rpc('team_save_member', {
    p_user: userId,
    p_role: role,
    p_agencies: ids(access?.agencies),
    p_accounts: ids(access?.accounts),
    p_projects: ids(access?.projects),
  })
  if (error) console.error('team_save_member:', error.message)
  return !error
}

// Super Admins also use the billing and agency screens under /admin, which keep their own list.
// The owner's "superadmin" row is never touched.
async function setAdminPages(email: string, allowed: boolean) {
  if (!email) return
  const db = createAdminClient()
  const { error } = allowed
    ? await db.from('admins').upsert({ email, role: 'admin' }, { onConflict: 'email', ignoreDuplicates: true })
    : await db.from('admins').delete().eq('email', email).eq('role', 'admin')
  if (error) console.error('admins list:', error.message)
}

async function isAgencyLogin(userId: string) {
  const { data } = await createAdminClient().from('agency_users').select('user_id').eq('user_id', userId).limit(1)
  return !!data?.length
}

// Emails the one-time link. If the email cannot be sent, the link is handed back to be copied ONLY
// for a login nobody has used yet: a link to an account in use would let whoever copies it sign in
// as that person (the owner included).
async function deliver(email: string, tokenHash: string, type: 'invite' | 'recovery', invited: boolean, unused: boolean): Promise<TeamResult> {
  const origin = (await headers()).get('origin') ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
  const link = `${origin}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&type=${type}&next=${encodeURIComponent('/set-password?next=/team')}`
  const sent = await sendNotificationEmail(
    email,
    invited ? 'You have been added to the Good Idea team' : 'Sign in to Good Idea',
    renderSignInEmail(link, invited, `${origin}/good-idea-logo-dark.png`),
    SENDER_NAME
  )
  const message = invited ? 'Invite sent' : 'Sign-in link sent'
  if (sent) return { ok: true, message }
  if (unused && !(await isSuperadmin(email))) return { ok: true, message, link, email }
  return { ok: false, error: 'The email could not be sent.' }
}

export async function invitePerson(input: { name: string; email: string; role: MemberRole; access: Access }): Promise<TeamResult> {
  if (!(await superAdmin())) return DENIED
  const name = String(input?.name ?? '').trim()
  const email = String(input?.email ?? '').trim().toLowerCase()
  const bad = validateInvite(name, email)
  if (bad) return { ok: false, error: bad }
  const role = input.role
  if (!isRole(role)) return FAILED

  const db = createAdminClient()
  const supabase = await createClient()
  const existing = (await listLogins()).find((u) => u.email?.toLowerCase() === email)
  if (existing) {
    const { data: already } = await supabase.from('staff').select('user_id').eq('user_id', existing.id).maybeSingle()
    if (already) return { ok: false, error: 'Someone already uses that email.' }
    // Never turn a client's login into a team login (our own admins are the exception).
    if ((await isAgencyLogin(existing.id)) && !(await isAdmin(email))) {
      return { ok: false, error: 'That email already belongs to an agency login.' }
    }
  }

  let userId = existing?.id
  let token: string | undefined
  if (!userId) {
    // team_invite: this login is one of ours, so no agency is created for it (migration 0038).
    const { data, error } = await db.auth.admin.generateLink({ type: 'invite', email, options: { data: { team_invite: 'true' } } })
    if (error || !data.user) return { ok: false, error: error?.message ?? 'Could not create the login.' }
    userId = data.user.id
    token = data.properties.hashed_token
  }

  // Undo everything if a later step fails, so a half-added person is never left behind.
  const undo = async () => {
    await supabase.from('staff').delete().eq('user_id', userId!)
    if (!existing) await db.auth.admin.deleteUser(userId!)
  }
  const { error: added } = await supabase.from('staff').insert({ user_id: userId, display_name: name, role })
  if (added || !(await saveAccess(userId, role, input.access))) {
    await undo()
    return FAILED
  }
  if (role === 'admin') await setAdminPages(email, true)
  revalidatePath('/team', 'layout')

  if (existing) {
    const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email })
    if (error) return { ok: false, error: `Added, but the sign-in link failed: ${error.message}` }
    return deliver(email, data.properties.hashed_token, 'recovery', true, !existing.last_sign_in_at)
  }
  return deliver(email, token!, 'invite', true, true)
}

async function member(userId: string) {
  const supabase = await createClient()
  const { data } = await supabase.from('staff').select('user_id, role, active').eq('user_id', userId).maybeSingle()
  if (!data) return null
  const { data: auth } = await createAdminClient().auth.admin.getUserById(userId)
  return auth.user ? { role: data.role as MemberRole, active: data.active as boolean, user: auth.user, email: auth.user.email ?? '' } : null
}

export async function savePerson(input: { id: string; role: MemberRole; access: Access }): Promise<TeamResult> {
  const ctx = await superAdmin()
  if (!ctx) return DENIED
  if (!isId(input?.id) || !isRole(input.role)) return FAILED
  if (input.id === ctx.userId && input.role !== 'admin') return { ok: false, error: 'You cannot change your own role.' }
  const m = await member(input.id)
  if (!m || !(await saveAccess(input.id, input.role, input.access))) return FAILED
  if (input.role === 'admin' && m.active) await setAdminPages(m.email, true)
  if (input.role !== 'admin' && m.role === 'admin') await setAdminPages(m.email, false)
  revalidatePath('/team', 'layout')
  return { ok: true, message: 'Saved' }
}

export async function sendSignInLink(id: string): Promise<TeamResult> {
  if (!(await superAdmin())) return DENIED
  const m = isId(id) ? await member(id) : null
  if (!m || !m.active || !m.email) return FAILED
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: 'recovery', email: m.email })
  if (error) return { ok: false, error: error.message }
  return deliver(m.email, data.properties.hashed_token, 'recovery', !m.user.last_sign_in_at, !m.user.last_sign_in_at)
}

// Deactivate: they cannot get in, and their comments and history stay. An invite nobody has used
// yet is cancelled instead: the person and the unused login are removed.
export async function deactivatePerson(id: string): Promise<TeamResult> {
  const ctx = await superAdmin()
  if (!ctx) return DENIED
  if (!isId(id)) return FAILED
  if (id === ctx.userId) return { ok: false, error: 'You cannot deactivate yourself.' }
  const m = await member(id)
  if (!m) return FAILED
  if (await isSuperadmin(m.email)) return { ok: false, error: 'The owner account cannot be deactivated.' }

  const db = createAdminClient()
  const supabase = await createClient()
  const agencyLogin = await isAgencyLogin(id)

  if (!m.user.last_sign_in_at && m.user.user_metadata?.team_invite === 'true' && !agencyLogin) {
    const { error } = await supabase.from('staff').delete().eq('user_id', id)
    if (error) return FAILED
    await setAdminPages(m.email, false)
    await db.auth.admin.deleteUser(id)
    revalidatePath('/team', 'layout')
    return { ok: true, message: 'Invite cancelled' }
  }

  const { error } = await supabase.from('staff').update({ active: false }).eq('user_id', id)
  if (error) return FAILED
  await setAdminPages(m.email, false)
  // A login that is also a client's stays usable for their agency; the team side is closed anyway.
  if (!agencyLogin) await db.auth.admin.updateUserById(id, { ban_duration: BANNED })
  revalidatePath('/team', 'layout')
  return { ok: true, message: 'Deactivated' }
}

export async function reactivatePerson(input: { id: string; role: MemberRole; access: Access }): Promise<TeamResult> {
  if (!(await superAdmin())) return DENIED
  if (!isId(input?.id) || !isRole(input.role)) return FAILED
  const m = await member(input.id)
  if (!m) return FAILED
  const supabase = await createClient()
  const { error } = await supabase.from('staff').update({ active: true }).eq('user_id', input.id)
  if (error || !(await saveAccess(input.id, input.role, input.access))) return FAILED
  await createAdminClient().auth.admin.updateUserById(input.id, { ban_duration: 'none' })
  if (input.role === 'admin') await setAdminPages(m.email, true)
  revalidatePath('/team', 'layout')
  return { ok: true, message: 'Reactivated' }
}
