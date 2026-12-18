'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { safeTeamNextPath } from '@/lib/safe-next'

export async function teamLogin(formData: FormData) {
  // Where they were headed before being sent to log in (checked again here:
  // the form field can be edited by anyone, so it is never trusted).
  const next = safeTeamNextPath(formData.get('next'))
  const keepNext = next ? '&next=' + encodeURIComponent(next) : ''

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email')),
    password: String(formData.get('password')),
  })
  if (error) {
    redirect('/team/login?error=' + encodeURIComponent(error.message) + keepNext)
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Only active team members may use this entrance. Others are signed back out.
  const { data: staff } = user
    ? await supabase.from('staff').select('active').eq('user_id', user.id).maybeSingle()
    : { data: null }
  if (!staff || !staff.active) {
    await supabase.auth.signOut()
    redirect(
      '/team/login?error=' +
        encodeURIComponent('That account is not an active team member.') +
        keepNext
    )
  }

  revalidatePath('/', 'layout')
  redirect(next ?? '/team')
}

export async function teamSignout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/team/login')
}
