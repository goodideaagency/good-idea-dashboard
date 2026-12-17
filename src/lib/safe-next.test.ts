import { describe, it, expect } from 'vitest'
import { safeNextPath, safeAdminNextPath, safeConfirmNextPath } from './safe-next'

describe('safeNextPath: allowed destinations', () => {
  it('allows a project page inside the dashboard', () => {
    expect(safeNextPath('/dashboard/projects/1k61qura4qr')).toBe('/dashboard/projects/1k61qura4qr')
  })

  it('allows the dashboard itself and keeps a query string', () => {
    expect(safeNextPath('/dashboard')).toBe('/dashboard')
    expect(safeNextPath('/dashboard/projects/abc?error=x')).toBe('/dashboard/projects/abc?error=x')
  })

  it('drops a #fragment (the server never sees it anyway)', () => {
    expect(safeNextPath('/dashboard/projects/abc#comments')).toBe('/dashboard/projects/abc')
  })
})

describe('safeNextPath: anything that could leave the site or the signed-in area is refused', () => {
  const refused: [string, unknown][] = [
    ['another site, absolute', 'https://evil.example/dashboard'],
    ['protocol-relative', '//evil.example/dashboard'],
    ['backslash trick', '/\\evil.example'],
    ['backslash host trick', '/\\/evil.example'],
    ['javascript url', 'javascript:alert(1)'],
    ['data url', 'data:text/html,<script>1</script>'],
    ['admin area', '/admin'],
    ['login page', '/login'],
    ['root', '/'],
    ['looks like dashboard but is not', '/dashboardx'],
    ['climbs out with dot-dot', '/dashboard/../admin'],
    ['encoded dot-dot', '/dashboard/%2e%2e/admin'],
    ['newline hides a second slash', '/\n/evil.example'],
    ['tab hides a second slash', '/\t/evil.example'],
    ['no leading slash', 'dashboard/projects/abc'],
    ['empty', ''],
    ['too long', '/dashboard/' + 'a'.repeat(600)],
    ['not text: number', 5],
    ['not text: null', null],
    ['not text: undefined', undefined],
    ['not text: a file upload object', {}],
  ]

  it.each(refused)('refuses %s', (_label, value) => {
    expect(safeNextPath(value)).toBeNull()
  })
})

describe('safeAdminNextPath: allowed destinations', () => {
  it('allows an admin page, with its query string', () => {
    expect(safeAdminNextPath('/admin/accounts/3f2c')).toBe('/admin/accounts/3f2c')
    expect(safeAdminNextPath('/admin/agencies/ab12?tab=credits')).toBe('/admin/agencies/ab12?tab=credits')
  })

  it('allows the admin home', () => {
    expect(safeAdminNextPath('/admin')).toBe('/admin')
  })

  it('drops a #fragment', () => {
    expect(safeAdminNextPath('/admin/intake-recovery#row-4')).toBe('/admin/intake-recovery')
  })
})

describe('safeAdminNextPath: anything outside the admin area is refused', () => {
  const refused: [string, unknown][] = [
    ['another site, absolute', 'https://evil.example/admin'],
    ['protocol-relative', '//evil.example/admin'],
    ['backslash trick', '/\\evil.example'],
    ['javascript url', 'javascript:alert(1)'],
    ['agency dashboard', '/dashboard/projects/abc'],
    ['agency login', '/login'],
    ['the admin login itself (would loop)', '/admin/login'],
    ['admin login with a query', '/admin/login?error=x'],
    ['below the admin login', '/admin/login/extra'],
    ['root', '/'],
    ['looks like admin but is not', '/administrator'],
    ['climbs out with dot-dot', '/admin/../dashboard'],
    ['encoded dot-dot', '/admin/%2e%2e/dashboard'],
    ['climbs into the login page', '/admin/accounts/../login'],
    ['newline hides a second slash', '/\n/evil.example'],
    ['no leading slash', 'admin/accounts/abc'],
    ['empty', ''],
    ['too long', '/admin/' + 'a'.repeat(600)],
    ['not text: number', 5],
    ['not text: null', null],
    ['not text: a file upload object', {}],
  ]

  it.each(refused)('refuses %s', (_label, value) => {
    expect(safeAdminNextPath(value)).toBeNull()
  })
})

describe('the two rules never cross over', () => {
  it('the agency rule refuses every admin page', () => {
    expect(safeNextPath('/admin')).toBeNull()
    expect(safeNextPath('/admin/accounts/abc')).toBeNull()
  })

  it('the admin rule refuses every agency page', () => {
    expect(safeAdminNextPath('/dashboard')).toBeNull()
    expect(safeAdminNextPath('/dashboard/projects/abc')).toBeNull()
  })
})

describe('safeConfirmNextPath: the destinations our emailed links really use', () => {
  it('allows the set-password page', () => {
    expect(safeConfirmNextPath('/set-password')).toBe('/set-password')
  })

  it('allows set-password carrying its own onward destination (the signup link)', () => {
    const real = '/set-password?next=' + encodeURIComponent('/dashboard/onboarding/new-client?price_id=price_1AbC')
    expect(safeConfirmNextPath(real)).toBe(real)
  })

  it('allows a dashboard page', () => {
    expect(safeConfirmNextPath('/dashboard')).toBe('/dashboard')
    expect(safeConfirmNextPath('/dashboard/projects/abc?x=1')).toBe('/dashboard/projects/abc?x=1')
  })
})

describe('safeConfirmNextPath: anything else is refused', () => {
  const refused: [string, unknown][] = [
    ['another site, absolute', 'https://evil.example'],
    ['another site, after set-password', 'https://evil.example/set-password'],
    ['protocol-relative', '//evil.example'],
    ['backslash trick', '/\\evil.example'],
    ['backslash host trick', '/\\/evil.example'],
    ['javascript url', 'javascript:alert(1)'],
    ['admin area', '/admin'],
    ['login page', '/login'],
    ['root', '/'],
    ['looks like set-password but is not', '/set-passwordx'],
    ['climbs out with dot-dot', '/set-password/../admin'],
    ['encoded dot-dot', '/dashboard/%2e%2e/admin'],
    ['newline hides a second slash', '/\n/evil.example'],
    ['no leading slash', 'set-password'],
    ['empty', ''],
    ['too long', '/set-password?' + 'a'.repeat(600)],
    ['not text: null', null],
    ['not text: undefined', undefined],
  ]

  it.each(refused)('refuses %s', (_label, value) => {
    expect(safeConfirmNextPath(value)).toBeNull()
  })
})
