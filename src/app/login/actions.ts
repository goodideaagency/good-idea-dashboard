'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isAdmin } from '@/lib/admin-auth'
import { isActiveStaff } from '@/lib/team-staff'
import { safeNextPath } from '@/lib/safe-next'

export async function login(formData: FormData) {
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email')),
    password: String(formData.get('password')),
  })

  // Where they were headed before being sent to log in (checked again here:
  // the form field can be edited by anyone, so it is never trusted).
  const next = safeNextPath(formData.get('next'))

  if (error) {
    redirect(
      '/login?error=' +
        encodeURIComponent(error.message) +
        (next ? '&next=' + encodeURIComponent(next) : '')
    )
  }

  const {
    data: { user },
  } = await supabase.auth.getUser()

  revalidatePath('/', 'layout')
  // Our own team lands in the team workspace. An admin who is not on the team yet still gets the old
  // admin area; everyone else goes back to the page they were headed to, or their dashboard.
  if (await isActiveStaff(user?.id)) redirect('/team')
  if (await isAdmin(user?.email)) redirect('/admin')
  redirect(next ?? '/dashboard')
}

export async function signout() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  redirect('/login')
}
