import { createClient } from '@/lib/supabase/server'
import { sendTeamEmailsSoon } from '@/lib/team-emails'

// Moves Scheduled work back to In Progress once it is within five days of its due date
// (wake_scheduled_work, migration 0034), and raises today's "due today" notifications (0037). Team
// pages call this before they read, so what they show is current; a daily job (api/team/daily) does the
// same when nobody is signed in. Running it again changes nothing.
export async function wakeDueWork(): Promise<void> {
  const supabase = await createClient()
  const { error } = await supabase.rpc('wake_scheduled_work', { p_lead: 5 })
  if (error) console.error('wake_scheduled_work failed:', error.message)
  const due = await supabase.rpc('team_notif_due_today')
  if (due.error) console.error('team_notif_due_today failed:', due.error.message)
  sendTeamEmailsSoon()
}
