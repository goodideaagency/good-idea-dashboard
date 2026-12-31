import { describe, expect, it } from 'vitest'
import { allowedSource, download } from './files.mjs'

const reply = (bytes) => async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer })

describe('ClickUp files', () => {
  it('only fetches from ClickUp', () => {
    expect(allowedSource('https://t123.p.clickup-attachments.com/a/b.png')).toBe(true)
    expect(allowedSource('https://clickup-attachments.com.example.org/b.png')).toBe(false)
    expect(allowedSource('http://attachments.clickup.com/b.png')).toBe(false)
  })

  it('trusts the contents, not the name', async () => {
    const url = 'https://attachments.clickup.com/x.png'
    expect((await download(url, reply([0x89, 0x50, 0x4e, 0x47, 1]))).type).toBe('image/png')
    await expect(download(url, reply([0x3c, 0x68, 0x74, 0x6d]))).rejects.toThrow('not a file type')
  })
})
