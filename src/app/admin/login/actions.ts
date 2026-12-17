'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isAdmin } from '@/lib/admin-auth'
import { safeAdminNextPath } from '@/lib/safe-next'

export async function adminLogin(formData: FormData) {
  // Where they were headed before being sent to log in (checked again here:
  // the form field can be edited by anyone, so it is never trusted).
  const next = safeAdminNextPath(formData.get('next'))
  const keepNext = next ? '&next=' + encodeURIComponent(next) : ''

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email')),
    password: String(formData.get('password')),
  })

  if (error) {
    redirect('/admin/login?error=' + encodeURIComponent(error.message) + keepNext)
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Only approved admins may use this entrance. Others are signed back out.
  if (!(await isAdmin(user?.email))) {
    await supabase.auth.signOut()
    redirect(
      '/admin/login?error=' +
        encodeURIComponent('That account does not have admin access.') +
        keepNext
    )
  }

  revalidatePath('/', 'layout')
  redirect(next ?? '/admin')
}
