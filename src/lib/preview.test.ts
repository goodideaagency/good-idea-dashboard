import { describe, it, expect } from 'vitest'
import { isPreviewImage, previewSrc, PREVIEW_TYPES } from './preview'

describe('image previews', () => {
  it('shows only the four picture types', () => {
    for (const name of ['a.png', 'a.JPG', 'a.jpeg', 'a.gif', 'shot.v2.webp']) expect(isPreviewImage(name)).toBe(true)
    for (const name of ['a.svg', 'a.pdf', 'a.html', 'png', 'a.png.exe', 'a.heic']) expect(isPreviewImage(name)).toBe(false)
    expect(PREVIEW_TYPES).not.toContain('image/svg+xml')
  })
  it('points at the signed-in preview address', () => {
    expect(previewSrc('abc')).toBe('/api/files/abc/preview')
    expect(previewSrc('abc', 'account')).toBe('/api/files/abc/preview?from=account')
  })
})
