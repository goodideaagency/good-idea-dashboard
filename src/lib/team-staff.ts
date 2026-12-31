// Whether a signed-in person is one of our own active team members, so sign-in can take them to the
// team workspace. Any problem counts as "no", which leaves sign-in behaving as before.

import { createClient } from '@/lib/supabase/server'

export async function isActiveStaff(userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false
  try {
    const supabase = await createClient()
    const { data } = await supabase.from('staff').select('active').eq('user_id', userId).maybeSingle()
    return !!data?.active
  } catch {
    return false
  }
}
