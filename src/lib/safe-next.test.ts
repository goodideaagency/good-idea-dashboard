import { describe, it, expect } from 'vitest'
import { safeNextPath } from './safe-next'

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
