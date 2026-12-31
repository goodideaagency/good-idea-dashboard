import { describe, it, expect } from 'vitest'
import { parseRichText, parseInline, MAX_BODY_CHARS } from './rich-text'

describe('parseInline', () => {
  it('leaves plain text alone', () => {
    expect(parseInline('hello world')).toEqual([{ t: 'text', v: 'hello world' }])
  })
  it('reads **bold** and *italic*', () => {
    expect(parseInline('a **b** c *d* e')).toEqual([
      { t: 'text', v: 'a ' }, { t: 'b', v: 'b' }, { t: 'text', v: ' c ' }, { t: 'i', v: 'd' }, { t: 'text', v: ' e' },
    ])
  })
  it('does not treat a lone star or a multiplication as formatting', () => {
    expect(parseInline('2 * 3 * 4')).toEqual([{ t: 'text', v: '2 * 3 * 4' }])
    expect(parseInline('5 stars*')).toEqual([{ t: 'text', v: '5 stars*' }])
  })
  it('makes http and https links clickable, leaving trailing punctuation outside the link', () => {
    expect(parseInline('see https://example.com/a?b=1, ok')).toEqual([
      { t: 'text', v: 'see ' }, { t: 'a', href: 'https://example.com/a?b=1', v: 'https://example.com/a?b=1' },
      { t: 'text', v: ',' }, { t: 'text', v: ' ok' },
    ])
    expect(parseInline('(http://x.test/page).')[1]).toMatchObject({ t: 'a', href: 'http://x.test/page' })
  })
  it('never makes any other kind of link (javascript:, data:, mailto:, ftp:)', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'mailto:a@b.c', 'ftp://x.test/f']) {
      expect(parseInline(bad).some((p) => p.t === 'a')).toBe(false)
    }
  })
  it('keeps angle brackets and quotes as plain text (React escapes them when drawing)', () => {
    const parts = parseInline('<script>alert("x")</script>')
    expect(parts).toEqual([{ t: 'text', v: '<script>alert("x")</script>' }])
  })
  it('a link that is really a script URL dressed up stays text', () => {
    expect(parseInline('https://')).toEqual([{ t: 'text', v: 'https://' }])
  })
})

describe('parseRichText', () => {
  it('returns nothing for empty or whitespace-only text', () => {
    expect(parseRichText('')).toEqual([])
    expect(parseRichText('  \n \n ')).toEqual([])
  })
  it('splits paragraphs on blank lines and keeps single line breaks', () => {
    const blocks = parseRichText('one\ntwo\n\nthree')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]).toMatchObject({ type: 'p' })
    expect((blocks[0] as { lines: unknown[] }).lines).toHaveLength(2)
  })
  it('turns "- " lines into a bullet list, but only when every line is a bullet', () => {
    expect(parseRichText('- a\n- b')[0]).toMatchObject({ type: 'ul' })
    expect(parseRichText('- a\nnot a bullet')[0]).toMatchObject({ type: 'p' })
    expect(parseRichText('• x\n• y')[0]).toMatchObject({ type: 'ul' })
  })
  it('accepts Windows line endings', () => {
    expect(parseRichText('a\r\n\r\nb')).toHaveLength(2)
  })
  it('stops at the maximum length', () => {
    const blocks = parseRichText('x'.repeat(MAX_BODY_CHARS + 500))
    const first = blocks[0] as { lines: { v: string }[][] }
    expect(first.lines[0][0].v.length).toBe(MAX_BODY_CHARS)
  })
})

describe('a link whose words are an address', () => {
  it('never puts one link inside another', () => {
    const parts = parseInline('[https://example.com/a](https://example.com/b)')
    expect(parts).toEqual([{ t: 'a', href: 'https://example.com/b', v: 'https://example.com/a' }])
  })
})

