'use server'

import { revalidatePath } from 'next/cache'
import { getTeamContext } from '@/lib/team-auth'
import { createClient } from '@/lib/supabase/server'

// The database only lets a person change their own notifications; the filters here say the same.
export async function setTeamNotificationRead(id: string, read: boolean) {
  const ctx = await getTeamContext()
  if (!ctx) return
  const supabase = await createClient()
  await supabase
    .from('notifications')
    .update({ read_at: read ? new Date().toISOString() : null })
    .eq('id', id)
    .eq('user_id', ctx.userId)
  revalidatePath('/team', 'layout')
}

export async function markAllTeamNotificationsRead() {
  const ctx = await getTeamContext()
  if (!ctx) return
  const supabase = await createClient()
  await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', ctx.userId)
    .not('team_type', 'is', null)
    .is('read_at', null)
  revalidatePath('/team', 'layout')
}
