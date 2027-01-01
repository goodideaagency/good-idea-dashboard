import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAdminRecipients } from '@/lib/admin-notify'
import { renderNotificationEmail, TEAM_FOOTER_REASON } from '@/lib/email-format'
import { sendNotificationEmail } from '@/lib/resend'
import { alreadyEmailed, groupEmails, teamEmailContent, type QueuedEmail } from '@/lib/team-email-content'

// Sends whatever team emails are waiting (queued by the database, migration 0052). Safe to call from
// anywhere, as often as you like: each email is handed to one caller. A failed one stays queued.
export async function sendTeamEmails(): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 }
  // Without email settings, leave the queue alone rather than use up its tries.
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) return result
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.rpc('claim_team_emails', { p_limit: 100 })
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as QueuedEmail[]
    if (rows.length === 0) return result

    const finish = async (ids: string[]) => {
      if (ids.length === 0) return
      const { error: failed } = await admin.from('team_email_queue').update({ done_at: new Date().toISOString() }).in('notification_id', ids)
      if (failed) console.error('team emails: could not mark as sent:', failed.message)
    }

    const admins = new Set(await getAdminRecipients())
    const skip = rows.filter((r) => !r.email || alreadyEmailed(r, admins))
    await finish(skip.map((r) => r.notification_id))

    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
    for (const group of groupEmails(rows.filter((r) => !skip.includes(r)))) {
      const { subject, details, path } = teamEmailContent(group)
      const html = renderNotificationEmail(subject, details, `${appUrl}${path}`, `${appUrl}/good-idea-logo-dark.png`, TEAM_FOOTER_REASON)
      if (await sendNotificationEmail(group[0].email!, subject, html)) {
        await finish(group.map((r) => r.notification_id))
        result.sent++
      } else {
        result.failed++
      }
    }
  } catch (error) {
    console.error('sendTeamEmails failed:', error)
  }
  return result
}

// Sends after the page or action has answered, so nobody waits for email.
export function sendTeamEmailsSoon(): void {
  after(async () => {
    await sendTeamEmails()
  })
}
