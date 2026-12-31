'use server'

// A team member's own account. Both actions act only on the signed-in person.

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getTeamContext } from '@/lib/team-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendNotificationEmail } from '@/lib/resend'
import { renderSignInEmail, SENDER_NAME } from '@/lib/email-format'

const back = (kind: 'saved' | 'error', text: string): never => redirect(`/team/account?${kind}=${encodeURIComponent(text)}`)

export async function updateMyName(formData: FormData) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const name = String(formData.get('name') || '').trim().slice(0, 80)
  if (!name) back('error', 'Please enter your name.')
  // Only this column, only this person's row: role and access are changed on the Team page.
  const { error } = await createAdminClient().from('staff').update({ display_name: name }).eq('user_id', ctx.userId)
  if (error) back('error', 'That did not save. Please try again.')
  revalidatePath('/team', 'layout')
  back('saved', 'Your name was updated.')
}

export async function sendMyPasswordLink() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: 'recovery', email: ctx.email })
  if (error) back('error', 'The email could not be sent.')
  const origin = (await headers()).get('origin') ?? process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
  const link = `${origin}/auth/confirm?token_hash=${encodeURIComponent(data.properties!.hashed_token)}&type=recovery&next=${encodeURIComponent('/set-password?next=/team')}`
  const sent = await sendNotificationEmail(ctx.email, 'Sign in to Good Idea', renderSignInEmail(link, false, `${origin}/good-idea-logo-dark.png`), SENDER_NAME)
  if (!sent) back('error', 'The email could not be sent.')
  back('saved', 'Check your inbox for a link to reset your password.')
}
