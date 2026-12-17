import { describe, it, expect } from 'vitest'
import { formatFromAddress, summarize, SENDER_NAME } from './email-format'

describe('formatFromAddress', () => {
  it('adds the Good Idea display name to a bare address', () => {
    expect(formatFromAddress('notifications@itsgoodidea.com')).toBe(
      'Good Idea <notifications@itsgoodidea.com>'
    )
    expect(SENDER_NAME).toBe('Good Idea')
  })

  it('trims stray whitespace', () => {
    expect(formatFromAddress('  notifications@itsgoodidea.com \n')).toBe(
      'Good Idea <notifications@itsgoodidea.com>'
    )
  })

  it('leaves an address that already has a name exactly as written', () => {
    expect(formatFromAddress('Acme Team <hi@itsgoodidea.com>')).toBe('Acme Team <hi@itsgoodidea.com>')
  })
})

const one = [{ taskName: 'PPC Account Audit' }]
const many = [{ taskName: 'PPC Account Audit' }, { taskName: 'PPC Account Audit' }]

describe('summarize without a client name (the in-app title, unchanged)', () => {
  it('matches the original wording', () => {
    expect(summarize('comment', one)).toBe('New comment on PPC Account Audit')
    expect(summarize('comment', many)).toBe('2 new comments on PPC Account Audit')
    expect(summarize('field_change', one)).toBe('Update on PPC Account Audit')
    expect(summarize('field_change', many)).toBe('2 updates on PPC Account Audit')
  })
})

describe('summarize with a client name (the email subject)', () => {
  it('puts the client before the task', () => {
    expect(summarize('comment', one, 'Acme Plumbing')).toBe(
      'New comment on Acme Plumbing: PPC Account Audit'
    )
    expect(summarize('comment', many, 'Acme Plumbing')).toBe(
      '2 new comments on Acme Plumbing: PPC Account Audit'
    )
    expect(summarize('field_change', one, 'Acme Plumbing')).toBe(
      'Update on Acme Plumbing: PPC Account Audit'
    )
    expect(summarize('field_change', many, 'Acme Plumbing')).toBe(
      '2 updates on Acme Plumbing: PPC Account Audit'
    )
  })

  it('does not repeat a client already named in the task', () => {
    expect(summarize('comment', [{ taskName: 'Acme Plumbing PPC Audit' }], 'acme plumbing')).toBe(
      'New comment on Acme Plumbing PPC Audit'
    )
  })

  it('ignores an empty or missing client name', () => {
    expect(summarize('comment', one, '')).toBe('New comment on PPC Account Audit')
    expect(summarize('comment', one, undefined)).toBe('New comment on PPC Account Audit')
  })

  it('keeps a client name with line breaks from breaking the subject', () => {
    const s = summarize('comment', one, 'Acme\r\nBcc: someone@example.com')
    expect(s).not.toMatch(/[\r\n]/)
    expect(s).toBe('New comment on Acme Bcc: someone@example.com: PPC Account Audit')
  })
})
