// Small, pure helpers for how our emails look in an inbox: the sender name and
// the subject line. Kept free of imports so they are trivial to test.

export const SENDER_NAME = 'Good Idea'
export const ADMIN_SENDER_NAME = 'Good Idea Admin'

// RESEND_FROM_EMAIL holds a bare address ("notifications@itsgoodidea.com"),
// which inboxes show as just "notifications". Add the display name so people
// see "Good Idea". An address that already has a name ("Name <a@b.com>") is
// left exactly as the owner wrote it.
export function formatFromAddress(from: string, name?: string): string {
  const f = from.trim()
  if (name !== undefined) {
    // An explicit name always wins (admin emails send as "Good Idea Admin").
    // Keep only the address part, and strip characters that could break the
    // header out of the name.
    const address = (f.match(/<([^>]+)>/)?.[1] ?? f).trim()
    const clean = name.replace(/[<>"\r\n]/g, ' ').replace(/\s{2,}/g, ' ').trim()
    return clean ? `${clean} <${address}>` : address
  }
  return f.includes('<') ? f : `${SENDER_NAME} <${f}>`
}

// Subjects are plain text built partly from user-typed names. Collapse any
// line breaks or runs of whitespace so a name can never break the header.
function oneLine(s: string): string {
  return s.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

// "New comment on <task>", "3 updates on <task>", and so on. When clientName is
// given, it leads the task so the recipient knows WHICH client this is about:
// "New comment on Acme Plumbing: PPC Account Audit". If the task's own name
// already contains the client, it is not repeated.
export function summarize(
  category: string,
  items: { taskName: string }[],
  clientName?: string
): string {
  const task = items[0]?.taskName ?? 'a task'
  const client = clientName ? oneLine(clientName) : ''
  const label =
    client && !task.toLowerCase().includes(client.toLowerCase()) ? `${client}: ${task}` : task

  const subject =
    category === 'comment'
      ? items.length === 1
        ? `New comment on ${label}`
        : `${items.length} new comments on ${label}`
      : items.length === 1
        ? `Update on ${label}`
        : `${items.length} updates on ${label}`
  return oneLine(subject)
}

// title/detail embed unescaped user input (a ClickUp comment's raw text, or a
// task name). Interpolating them straight into HTML once let anyone who can
// post a comment inject markup into every teammate's notification email
// (phishing links, tracking pixels, spoofed content). Always escape.
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Only absolute http(s) links are usable in an email. A relative path (what we
// get if NEXT_PUBLIC_APP_URL is missing) would be a dead link, so it is dropped
// and the email is sent without a button rather than with a broken one.
function safeLink(url: string): string | null {
  return /^https?:\/\/[^\s"'<>]+$/i.test(url) ? url : null
}

// Brand colors from docs/platform/brand.md. Email clients ignore web fonts and
// most CSS, so this is inline styles, a table-based button, and system fonts.
const FONT = "-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

// The wordmark is 500x105 (see src/components/logo.tsx). Shown 24px tall; the
// width keeps that ratio so it is never stretched. Many email apps block remote
// images until the reader allows them, so width/height are set (the layout does
// not jump) and the alt text keeps the brand name readable either way.
const LOGO_HEIGHT = 24
const LOGO_WIDTH = Math.round(LOGO_HEIGHT * (500 / 105))
const FOOTER_LOGO_HEIGHT = 16
const FOOTER_LOGO_WIDTH = Math.round(FOOTER_LOGO_HEIGHT * (500 / 105))

// Shown in the footer of every notification email.
export const COMPANY_ADDRESS = 'Good Buddies Corp., West Palm Beach, FL 33411'
export const FOOTER_REASON =
  "You got this email because you're a member of your agency's account on the Good Idea platform."

export const TEAM_FOOTER_REASON = 'You got this email because you are on the Good Idea team.'

// The footer under the card: why the reader got the email, then a small logo
// and the company address.
function renderFooter(logoSrc: string | null, reason: string): string {
  const footerLogo = logoSrc
    ? `<td style="padding:0 12px 0 0;vertical-align:middle;"><img src="${escapeHtml(logoSrc)}" alt="Good Idea" width="${FOOTER_LOGO_WIDTH}" height="${FOOTER_LOGO_HEIGHT}" style="display:block;border:0;outline:none;height:${FOOTER_LOGO_HEIGHT}px;width:${FOOTER_LOGO_WIDTH}px;opacity:0.55;"></td>`
    : ''
  return (
    `<div style="max-width:560px;margin:0 auto;padding:20px 24px 0 24px;font-size:12px;line-height:1.5;color:#6b6b6b;">` +
    `<p style="margin:0 0 12px 0;">${escapeHtml(reason)}</p>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>${footerLogo}` +
    `<td style="vertical-align:middle;font-size:12px;color:#6b6b6b;">${escapeHtml(COMPANY_ADDRESS)}</td></tr></table>` +
    `</div>`
  )
}

export function renderNotificationEmail(
  title: string,
  details: string[],
  url: string,
  logoUrl?: string,
  footerReason: string = FOOTER_REASON
): string {
  const link = safeLink(url)
  const logoSrc = logoUrl ? safeLink(logoUrl) : null
  const logo = logoSrc
    ? `<img src="${escapeHtml(logoSrc)}" alt="Good Idea" width="${LOGO_WIDTH}" height="${LOGO_HEIGHT}" style="display:block;border:0;outline:none;height:${LOGO_HEIGHT}px;width:${LOGO_WIDTH}px;margin:0 0 20px 0;">`
    : ''
  const href = link ? escapeHtml(link) : null
  const heading = href
    ? `<a href="${href}" style="color:#1a1a1a;text-decoration:underline;">${escapeHtml(title)}</a>`
    : escapeHtml(title)
  const lines = details
    .map((d) => `<li style="margin:0 0 8px 0;">${escapeHtml(d)}</li>`)
    .join('')
  const button = href
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0 0;"><tr><td style="background:#F7CF4A;border-radius:6px;"><a href="${href}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:600;color:#1a1a1a;text-decoration:none;">View project</a></td></tr></table><p style="margin:16px 0 0 0;font-size:12px;color:#6b6b6b;">You will be asked to sign in first.</p>`
    : ''
  const footer = renderFooter(logoSrc, footerReason)
  return (
    `<div style="background:#FFFCF3;padding:24px;font-family:${FONT};color:#292929;">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #ECE7D8;border-radius:8px;padding:24px;">` +
    logo +
    `<p style="margin:0 0 16px 0;font-size:18px;font-weight:600;line-height:1.3;color:#1a1a1a;">${heading}</p>` +
    `<ul style="margin:0;padding:0 0 0 20px;font-size:15px;line-height:1.5;">${lines}</ul>` +
    button +
    `</div>` +
    footer +
    `</div>`
  )
}

// The email that lets a new team member set their password (or an existing one get back in).
export function renderSignInEmail(url: string, invited: boolean, logoUrl?: string): string {
  const link = safeLink(url)
  const logoSrc = logoUrl ? safeLink(logoUrl) : null
  const logo = logoSrc
    ? `<img src="${escapeHtml(logoSrc)}" alt="Good Idea" width="${LOGO_WIDTH}" height="${LOGO_HEIGHT}" style="display:block;border:0;outline:none;height:${LOGO_HEIGHT}px;width:${LOGO_WIDTH}px;margin:0 0 20px 0;">`
    : ''
  const heading = invited ? 'You have been added to the Good Idea team' : 'Sign in to Good Idea'
  const button = link
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0 0;"><tr><td style="background:#F7CF4A;border-radius:6px;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:600;color:#1a1a1a;text-decoration:none;">Set your password</a></td></tr></table><p style="margin:16px 0 0 0;font-size:12px;color:#6b6b6b;">This link works once.</p>`
    : ''
  return (
    `<div style="background:#FFFCF3;padding:24px;font-family:${FONT};color:#292929;">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #ECE7D8;border-radius:8px;padding:24px;">` +
    logo +
    `<p style="margin:0 0 16px 0;font-size:18px;font-weight:600;line-height:1.3;color:#1a1a1a;">${heading}</p>` +
    button +
    `</div>` +
    renderFooter(logoSrc, TEAM_FOOTER_REASON) +
    `</div>`
  )
}

// ---------------------------------------------------------------------------
// Emails to OUR team (admins) about things clients do on the platform.
// ---------------------------------------------------------------------------

export const ADMIN_FOOTER_REASON =
  "You got this email because you're an admin on the Good Idea platform."

export type AdminEventKind =
  | 'service_added'
  | 'credit_project'
  | 'paid_project'
  | 'payment_failed'
  | 'cancellation_scheduled'
  | 'subscription_canceled'
  | 'agency_signup'
  | 'client_added'
  | 'intake_failed'
  | 'credits_blocked'

const ADMIN_SUBJECT_PREFIX: Record<AdminEventKind, string> = {
  service_added: 'New Service Added',
  credit_project: 'New Credit Project',
  paid_project: 'New Paid Project',
  payment_failed: 'Payment Failed',
  cancellation_scheduled: 'Cancellation Scheduled',
  subscription_canceled: 'Subscription Canceled',
  agency_signup: 'New Agency Signed Up',
  client_added: 'New Client Added',
  intake_failed: 'Intake Not Synced',
  credits_blocked: 'Not Enough Credits',
}

// "New Service Added: Client Name - Service Title". The two names are typed by
// agencies, so line breaks are flattened (see oneLine).
export function adminSubject(kind: AdminEventKind, first: string, second: string): string {
  return oneLine(`${ADMIN_SUBJECT_PREFIX[kind]}: ${oneLine(first)} - ${oneLine(second)}`)
}

export type AdminEmailContent = {
  heading: string
  rows: { label: string; value: string }[]
  button?: { label: string; url: string }
  link?: { label: string; url: string }
  logoUrl?: string
}

export function renderAdminEmail(c: AdminEmailContent): string {
  const logoSrc = c.logoUrl ? safeLink(c.logoUrl) : null
  const logo = logoSrc
    ? `<img src="${escapeHtml(logoSrc)}" alt="Good Idea" width="${LOGO_WIDTH}" height="${LOGO_HEIGHT}" style="display:block;border:0;outline:none;height:${LOGO_HEIGHT}px;width:${LOGO_WIDTH}px;margin:0 0 20px 0;">`
    : ''
  const rows = c.rows
    .filter((r) => r.value.trim() !== '')
    .map(
      (r) =>
        `<tr><td style="padding:0 16px 8px 0;font-size:13px;color:#6b6b6b;vertical-align:top;white-space:nowrap;">${escapeHtml(r.label)}</td>` +
        `<td style="padding:0 0 8px 0;font-size:15px;color:#292929;vertical-align:top;">${escapeHtml(r.value)}</td></tr>`
    )
    .join('')
  const buttonHref = c.button ? safeLink(c.button.url) : null
  const button =
    c.button && buttonHref
      ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;"><tr><td style="background:#F7CF4A;border-radius:6px;"><a href="${escapeHtml(buttonHref)}" style="display:inline-block;padding:12px 22px;font-family:${FONT};font-size:14px;font-weight:600;color:#1a1a1a;text-decoration:none;">${escapeHtml(c.button.label)}</a></td></tr></table>`
      : ''
  const linkHref = c.link ? safeLink(c.link.url) : null
  const link =
    c.link && linkHref
      ? `<p style="margin:16px 0 0 0;font-size:14px;"><a href="${escapeHtml(linkHref)}" style="color:#1a1a1a;text-decoration:underline;">${escapeHtml(c.link.label)}</a></p>`
      : ''
  return (
    `<div style="background:#FFFCF3;padding:24px;font-family:${FONT};color:#292929;">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #ECE7D8;border-radius:8px;padding:24px;">` +
    logo +
    `<p style="margin:0 0 16px 0;font-size:18px;font-weight:600;line-height:1.3;color:#1a1a1a;">${escapeHtml(c.heading)}</p>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0">${rows}</table>` +
    button +
    link +
    `</div>` +
    renderFooter(logoSrc, ADMIN_FOOTER_REASON) +
    `</div>`
  )
}
