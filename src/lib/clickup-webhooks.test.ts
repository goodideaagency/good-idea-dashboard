import { describe, it, expect } from 'vitest'
import crypto from 'crypto'
import { verifyClickUpSignature } from './clickup-webhooks'

const SECRET = 'test-webhook-secret'
const body = JSON.stringify({ event: 'taskCommentPosted', task_id: 'abc123' })
const sign = (payload: string, secret: string) =>
  crypto.createHmac('sha256', secret).update(payload).digest('hex')

describe('verifyClickUpSignature', () => {
  it('accepts a correctly signed body', () => {
    expect(verifyClickUpSignature(body, sign(body, SECRET), SECRET)).toBe(true)
  })

  it('rejects a body that was changed after signing', () => {
    const tampered = body.replace('abc123', 'zzz999')
    expect(verifyClickUpSignature(tampered, sign(body, SECRET), SECRET)).toBe(false)
  })

  it('rejects a signature made with the wrong secret', () => {
    expect(verifyClickUpSignature(body, sign(body, 'other-secret'), SECRET)).toBe(false)
  })

  it('rejects a missing signature header', () => {
    expect(verifyClickUpSignature(body, null, SECRET)).toBe(false)
  })

  it('rejects everything when no secret is configured, instead of letting it through', () => {
    expect(verifyClickUpSignature(body, sign(body, SECRET), '')).toBe(false)
    expect(verifyClickUpSignature(body, sign(body, SECRET), undefined)).toBe(false)
  })

  it('rejects a signature of the wrong length without throwing', () => {
    expect(verifyClickUpSignature(body, 'abc', SECRET)).toBe(false)
  })
})
