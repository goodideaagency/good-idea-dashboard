import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { isAdmin } from '@/lib/admin-auth'
import { isActiveStaff } from '@/lib/team-staff'

export default async function Home() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Our team goes to the workspace (an admin not on it yet, to the old admin); everyone else to their dashboard.
  // (The proxy sends logged-out visitors to the right login page.)
  if (user && (await isActiveStaff(user.id))) redirect('/team')
  if (user && (await isAdmin(user.email))) redirect('/admin')
  redirect('/dashboard')
}
