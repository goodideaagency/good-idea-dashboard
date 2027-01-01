import { createAdminClient } from '@/lib/supabase/admin'
import { renderNotificationEmail } from '@/lib/email-format'
import { sendNotificationEmail } from '@/lib/resend'

type ClientEmail = { notification_id: string; email: string | null; subject: string; details: string[]; url: string | null }

// Sends the agency emails waiting in the queue (migration 0054), for one batch or for all of them.
// Each is handed to one caller, and leaves the queue only once the provider accepted it.
export async function sendClientEmails(batchId?: string): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 }
  // Without email settings, leave the queue alone rather than use up its tries.
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) return result
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('claim_client_emails', { p_batch: batchId ?? null })
  if (error) throw new Error(error.message)

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? ''
  for (const row of (data ?? []) as ClientEmail[]) {
    const html = renderNotificationEmail(row.subject, row.details, `${appUrl}${row.url ?? '/dashboard'}`, `${appUrl}/good-idea-logo-dark.png`)
    const accepted = !row.email || (await sendNotificationEmail(row.email, row.subject, html, undefined, `client-${row.notification_id}`))
    // A refused one is released so the next try can take it straight away.
    const { error: failed } = await admin
      .from('client_email_queue')
      .update(accepted ? { done_at: new Date().toISOString() } : { claimed_at: null })
      .eq('notification_id', row.notification_id)
    if (failed) console.error('client emails: could not update the queue:', failed.message)
    if (accepted) result.sent++
    else result.failed++
  }
  return result
}
