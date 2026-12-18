import { describe, it, expect } from 'vitest'
import {
  ALLOWED_TYPES, MAX_FILE_BYTES, buildStoragePath, formatBytes, guessContentType, safeFileName, validateUpload,
} from './files'

describe('guessContentType', () => {
  it('trusts a reported type that is on the list', () => {
    expect(guessContentType('a.pdf', 'application/pdf')).toBe('application/pdf')
    expect(guessContentType('a', 'IMAGE/PNG; charset=binary')).toBe('image/png')
  })
  it('falls back to the file ending when the browser reports nothing useful', () => {
    expect(guessContentType('report.csv', '')).toBe('text/csv')
    expect(guessContentType('clip.MOV', 'application/octet-stream')).toBe('video/quicktime')
    expect(guessContentType('data.csv', null)).toBe('text/csv')
  })
  it('refuses a real type that is not allowed, even with an innocent-looking ending', () => {
    expect(guessContentType('evil.pdf', 'text/html')).toBeNull()
    expect(guessContentType('logo.png', 'image/svg+xml')).toBeNull()
    expect(guessContentType('run.png', 'application/x-msdownload')).toBeNull()
  })
  it('refuses unknown endings and no ending', () => {
    expect(guessContentType('setup.exe', '')).toBeNull()
    expect(guessContentType('page.html', 'application/octet-stream')).toBeNull()
    expect(guessContentType('noending', '')).toBeNull()
  })
  it('never lists web pages, scripts, SVG or programs as allowed', () => {
    for (const bad of ['text/html', 'image/svg+xml', 'application/javascript', 'application/x-msdownload', 'application/x-sh']) {
      expect(ALLOWED_TYPES).not.toContain(bad)
    }
  })
})

describe('safeFileName', () => {
  it('keeps ordinary names', () => {
    expect(safeFileName('Q4 report (final).pdf')).toBe('Q4 report _final_.pdf')
  })
  it('drops any folder part and climbing tricks', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd')
    expect(safeFileName('C:\\Users\\me\\secret.txt')).toBe('secret.txt')
    expect(safeFileName('a/../b.pdf')).toBe('b.pdf')
    expect(safeFileName('..hidden..name..pdf')).toBe('hidden.name.pdf')
  })
  it('never returns an empty name', () => {
    expect(safeFileName('')).toBe('file')
    expect(safeFileName('///')).toBe('file')
    expect(safeFileName('....')).toBe('file')
  })
  it('replaces odd characters and keeps the ending when shortening', () => {
    expect(safeFileName('naïve café <img src=x>.png')).toBe('naive cafe _img src_x_.png')
    const long = safeFileName('x'.repeat(300) + '.pdf')
    expect(long.length).toBeLessThanOrEqual(120)
    expect(long.endsWith('.pdf')).toBe(true)
  })
})

describe('buildStoragePath', () => {
  it('puts the file in its own agency and project folder, with no way out of it', () => {
    const p = buildStoragePath('agency-1', 'proj-1', 'file-1', '../../x.pdf')
    expect(p).toBe('agency-1/proj-1/file-1-x.pdf')
    expect(p).not.toContain('..')
    expect(p.split('/')).toHaveLength(3)
  })
})

describe('validateUpload', () => {
  it('accepts a normal file', () => {
    expect(validateUpload({ name: 'plan.pdf', size: 1000, type: 'application/pdf' })).toEqual({
      ok: true, contentType: 'application/pdf', fileName: 'plan.pdf',
    })
  })
  it('refuses empty files, files over 25 MB, and disallowed kinds, with a plain message', () => {
    expect(validateUpload({ name: 'a.pdf', size: 0, type: 'application/pdf' })).toMatchObject({ ok: false })
    const big = validateUpload({ name: 'a.pdf', size: MAX_FILE_BYTES + 1, type: 'application/pdf' })
    expect(big).toMatchObject({ ok: false })
    if (!big.ok) expect(big.error).toContain('25 MB')
    const bad = validateUpload({ name: 'a.exe', size: 5, type: '' })
    if (!bad.ok) expect(bad.error).toContain('not an allowed kind')
    expect(validateUpload({ name: 'a.pdf', size: NaN, type: 'application/pdf' })).toMatchObject({ ok: false })
  })
  it('allows exactly 25 MB', () => {
    expect(validateUpload({ name: 'a.zip', size: MAX_FILE_BYTES, type: 'application/zip' })).toMatchObject({ ok: true })
  })
})

describe('formatBytes', () => {
  it('reads naturally', () => {
    expect(formatBytes(500)).toBe('500 B')
    expect(formatBytes(2048)).toBe('2 KB')
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1.5 MB')
    expect(formatBytes(20 * 1024 * 1024)).toBe('20 MB')
  })
})
