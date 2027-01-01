import { formatFromAddress } from './email-format'

// Sends a notification email via Resend. If RESEND_API_KEY isn't set yet,
// this silently no-ops -- in-app notifications still get written either way.
// fromName overrides the display name (admin emails use "Good Idea Admin").
export async function sendNotificationEmail(
  to: string,
  subject: string,
  bodyHtml: string,
  fromName?: string,
  // Repeating a send with the same key within a day delivers it only once.
  idempotencyKey?: string
): Promise<boolean> {
  // Made-up test logins (the reserved .invalid domain) can never receive mail. Count them as handled.
  if (/\.invalid$/i.test(to.trim())) return true
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.RESEND_FROM_EMAIL
  if (!apiKey || !from) return false

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ from: formatFromAddress(from, fromName), to, subject, html: bodyHtml }),
    })
    // A non-2xx here (bad/restricted key, unverified from-domain, rate
    // limit) previously vanished completely -- fetch doesn't throw on an
    // HTTP error status, so this always silently "succeeded" from the
    // caller's point of view even when Resend rejected the send outright.
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.error(`sendNotificationEmail: Resend returned ${res.status} for ${to}: ${body}`)
    }
    return res.ok
  } catch (err) {
    // Still best-effort -- the in-app notification is the source of truth,
    // so a delivery failure here must never break the notification
    // pipeline. Logged so it's at least visible instead of invisible.
    console.error('sendNotificationEmail: request failed:', err)
    return false
  }
}
