import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendClientEmails } from '@/lib/client-emails'
import { sendTeamEmails } from '@/lib/team-emails'

// Every morning (vercel.json): brings recurring work back when it is nearly due, raises "due today"
// alerts, and sends the team's emails, whether or not anyone has opened the app. Repeating it is harmless.
export const maxDuration = 60

export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }
  const admin = createAdminClient()
  const woke = await admin.rpc('wake_scheduled_work', { p_lead: 5 })
  const due = await admin.rpc('team_notif_due_today')
  const emails = await sendTeamEmails()
  const errors = [woke.error, due.error].flatMap((e) => (e ? [e.message] : []))
  // A second chance each day for any client email that was refused.
  const clientEmails = await sendClientEmails().catch((e: Error) => {
    errors.push(e.message)
    return null
  })
  if (errors.length) console.error('team daily run:', errors.join('; '))
  return NextResponse.json({ woke: woke.data, due: due.data, emails, clientEmails, errors }, { status: errors.length ? 500 : 200 })
}
