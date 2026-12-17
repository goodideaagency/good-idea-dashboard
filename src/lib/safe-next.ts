// After logging in, send people back to the page they were trying to reach
// (for example the project a notification email linked to).
//
// The destination arrives in a URL, so it is untrusted. If we redirected to
// whatever it said, anyone could craft a login link that bounces a person to a
// lookalike site right after they type their password (an "open redirect").
// So only a page inside /dashboard on this same site is ever allowed; anything
// else returns null and the caller falls back to its normal destination.

const BASE = 'https://same-site.invalid'
const MAX_LENGTH = 500

export function safeNextPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (raw.length === 0 || raw.length > MAX_LENGTH) return null
  // Control characters (newlines, tabs, ...) are never legitimate here, and
  // URL parsers silently strip some of them, which can hide a second slash.
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null
  if (!raw.startsWith('/') || raw.startsWith('//')) return null

  let url: URL
  try {
    url = new URL(raw, BASE)
  } catch {
    return null
  }
  // Must still be this site after parsing, and inside the signed-in area.
  if (url.origin !== BASE) return null
  if (url.pathname !== '/dashboard' && !url.pathname.startsWith('/dashboard/')) return null

  return url.pathname + url.search
}
