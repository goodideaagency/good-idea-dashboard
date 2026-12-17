// After logging in, send people back to the page they were trying to reach
// (for example the project a notification email linked to).
//
// The destination arrives in a URL, so it is untrusted. If we redirected to
// whatever it said, anyone could craft a login link that bounces a person to a
// lookalike site right after they type their password (an "open redirect").
// So only a page inside the right area of this same site is ever allowed;
// anything else returns null and the caller falls back to its normal
// destination.
//
// There are separate rules per entrance, so none can be used to push a person
// somewhere it was never meant to go: the agency login and the set-password and
// new-client forms only ever return to /dashboard pages, the admin login only
// to /admin pages, and links in our emails (invite, password reset, sign-in)
// only to the set-password page or a /dashboard page.

const BASE = 'https://same-site.invalid'
const MAX_LENGTH = 500

function safeInternalPath(raw: unknown, isAllowed: (pathname: string) => boolean): string | null {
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
  // Must still be this site after parsing (this also resolves "..", so a path
  // cannot climb out of its area), and inside the allowed area.
  if (url.origin !== BASE) return null
  if (!isAllowed(url.pathname)) return null

  return url.pathname + url.search
}

const inArea = (area: string) => (pathname: string) =>
  pathname === area || pathname.startsWith(area + '/')

// Agency login, set-password form, new-client form: a page inside /dashboard.
export function safeNextPath(raw: unknown): string | null {
  return safeInternalPath(raw, inArea('/dashboard'))
}

// Admin login: a page inside /admin, but never the login page itself (that
// would just bring them back to the form they came from).
export function safeAdminNextPath(raw: unknown): string | null {
  const inAdmin = inArea('/admin')
  const inAdminLogin = inArea('/admin/login')
  return safeInternalPath(raw, (p) => inAdmin(p) && !inAdminLogin(p))
}

// The one-time links we email (invite, password reset, sign-in after signup):
// the page that sets a password (which may carry its own onward destination in
// its query string), or a page inside /dashboard.
export function safeConfirmNextPath(raw: unknown): string | null {
  const inSetPassword = inArea('/set-password')
  const inDashboard = inArea('/dashboard')
  return safeInternalPath(raw, (p) => inSetPassword(p) || inDashboard(p))
}
