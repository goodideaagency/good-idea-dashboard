import { describe, expect, it } from 'vitest'
import { stateOf } from './system-status'

describe('stateOf', () => {
  it('tells a missing setting apart from a failure', () => {
    expect(stateOf({ ok: true, detail: 'key accepted' })).toBe('working')
    expect(stateOf({ ok: false, detail: 'RESEND_API_KEY is not set' })).toBe('unset')
    expect(stateOf({ ok: false, detail: 'Resend returned 401' })).toBe('broken')
    expect(stateOf(undefined)).toBe('broken')
  })
})
