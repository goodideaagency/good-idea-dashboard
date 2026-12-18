import { describe, it, expect } from 'vitest'
import { maskSensitive, MASK } from './sensitive'

describe('maskSensitive: things that must be hidden', () => {
  const hidden: [string, string, string][] = [
    ['a password with a colon', 'login is bob and password: Hunter2!', 'Hunter2!'],
    ['a password with an equals sign', 'pwd=abc123', 'abc123'],
    ['a plain-English password', 'my password is Sup3rSecret ok', 'Sup3rSecret'],
    ['a quoted passphrase with a space', 'password: "correct horse"', 'horse'],
    ['a single-quoted passphrase', "pwd = 'blue tractor 99'", 'tractor'],
    ['a passcode', 'Passcode: 482913', '482913'],
    ['an api key line', 'API key: abcd1234efgh5678', 'abcd1234efgh5678'],
    ['a token line', 'token = zzzz9999', 'zzzz9999'],
    ['a Stripe live key', 'use sk_live_51HabcdefGHIJKLmnop for it', 'sk_live_51HabcdefGHIJKLmnop'],
    ['a Stripe webhook secret', 'whsec_abcdefghij1234567890', 'whsec_abcdefghij1234567890'],
    ['an AWS key', 'AKIAIOSFODNN7EXAMPLE is the id', 'AKIAIOSFODNN7EXAMPLE'],
    ['a GitHub token', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'],
    ['a Supabase secret key', 'sb_secret_AbCdEfGhIjKlMnOpQrStUvWxYz', 'sb_secret_AbCdEfGhIjKlMnOpQrStUvWxYz'],
    ['a web token', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U', 'eyJhbGciOiJIUzI1NiJ9'],
    ['a password inside a web address', 'ftp://admin:s3cr3t@host.example/path', 's3cr3t'],
    ['a card number (Visa test number)', 'card 4242 4242 4242 4242 exp 12/30', '4242 4242 4242 4242'],
    ['a private key block', '-----BEGIN RSA PRIVATE KEY-----\nMIIEabc\n-----END RSA PRIVATE KEY-----', 'MIIEabc'],
  ]
  it.each(hidden)('hides %s', (_label, input, secret) => {
    const r = maskSensitive(input)
    expect(r.text).not.toContain(secret)
    expect(r.text).toContain(MASK)
    expect(r.masked).toBeGreaterThanOrEqual(1)
  })

  it('keeps the words around the secret so the message still reads', () => {
    expect(maskSensitive('Hi, the password: Hunter2! is for the dashboard').text).toBe(
      `Hi, the password: ${MASK} is for the dashboard`
    )
  })

  it('counts each thing it hides', () => {
    expect(maskSensitive('password: a1 and token: b2').masked).toBe(2)
  })
})

describe('maskSensitive: ordinary text must survive', () => {
  const fine = [
    'Please send the monthly report by Friday.',
    'We reset the password last week and it is working now.',
    'The token of appreciation was nice.',
    'Call me at 561-555-0123 or 5615550123',
    'Order number 1234567890123 was shipped',
    'Budget is $12,500 and we spend 4,242 per week',
    'See https://example.com/path?x=1 for details',
    'secretary will call back',
    'pin the post to the top of the page',
    'A 16 digit number that fails the check: 1234 5678 9012 3456',
  ]
  it.each(fine)('leaves alone: %s', (input) => {
    expect(maskSensitive(input)).toEqual({ text: input, masked: 0 })
  })
})

describe('maskSensitive: running it twice changes nothing more', () => {
  it('is stable (already-masked text is not masked again)', () => {
    const once = maskSensitive('password: Hunter2! and sk_live_51HabcdefGHIJKLmnop')
    const twice = maskSensitive(once.text)
    expect(twice.text).toBe(once.text)
    expect(twice.masked).toBe(0)
  })
  it('handles empty text', () => {
    expect(maskSensitive('')).toEqual({ text: '', masked: 0 })
  })
})
