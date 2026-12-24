import { describe, it, expect } from 'vitest'
import { editorToRichText, type EditorNode } from './editor-to-rich-text'
import { parseRichText, ZWSP, type Inline } from './rich-text'

const t = (text: string, ...marks: string[]): EditorNode => ({ type: 'text', text, marks: marks.map((type) => ({ type })) })
const link = (text: string, href: string): EditorNode => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] })
const p = (...content: EditorNode[]): EditorNode => ({ type: 'paragraph', content })
const li = (...content: EditorNode[]): EditorNode => ({ type: 'listItem', content })
const doc = (...content: EditorNode[]): EditorNode => ({ type: 'doc', content })
const firstLine = (s: string) => (parseRichText(s)[0] as { lines: Inline[][] }).lines[0]

describe('editorToRichText', () => {
  it('is empty for an empty editor', () => {
    expect(editorToRichText(doc({ type: 'paragraph' }))).toBe('')
  })
  it('keeps bold, italic and underline, with spaces outside the markers', () => {
    const out = editorToRichText(doc(p(t('a '), t('bold ', 'bold'), t('it', 'italic'), t(' and '), t('under', 'underline'))))
    expect(out).toBe('a **bold** *it* and __under__')
    expect(firstLine(out).map((x) => x.t)).toEqual(['text', 'b', 'text', 'i', 'text', 'u'])
  })
  it('reads back all three styles on one word', () => {
    const out = editorToRichText(doc(p(t('all', 'bold', 'italic', 'underline'))))
    expect(out).toBe('__***all***__')
    expect(firstLine(out)).toEqual([{ t: 'u', v: 'all', kids: [{ t: 'b', v: 'all', kids: [{ t: 'i', v: 'all' }] }] }])
  })
  it('separates two touching styled words so both still read', () => {
    const out = editorToRichText(doc(p(t('one', 'bold'), t('two', 'italic'))))
    expect(out).toBe(`**one**${ZWSP}*two*`)
    expect(firstLine(out).filter((x) => x.t !== 'text').map((x) => x.v)).toEqual(['one', 'two'])
  })
  it('writes a named link, and a bare one when the words are the address', () => {
    expect(editorToRichText(doc(p(link('our site', 'https://example.com/'))))).toBe('[our site](https://example.com/)')
    expect(editorToRichText(doc(p(link('https://example.com/a', 'https://example.com/a'))))).toBe('https://example.com/a')
    expect(firstLine('[our site](https://example.com/)')).toEqual([{ t: 'a', href: 'https://example.com/', v: 'our site' }])
  })
  it('never makes a link out of any other kind of address', () => {
    expect(editorToRichText(doc(p(link('x', 'javascript:alert(1)'))))).toBe('x')
    expect(firstLine('[x](javascript:alert(1))').some((part) => part.t === 'a')).toBe(false)
  })
  it('writes numbered and indented lists that read back the same shape', () => {
    const out = editorToRichText(
      doc({
        type: 'orderedList',
        content: [li(p(t('first')), { type: 'bulletList', content: [li(p(t('inside')))] }), li(p(t('second')))],
      }),
    )
    expect(out).toBe('1. first\n  - inside\n2. second')
    expect(parseRichText(out)[0]).toMatchObject({
      type: 'ol',
      levels: [{ depth: 0, ordered: true }, { depth: 1, ordered: false }, { depth: 0, ordered: true }],
    })
  })
  it('puts a blank line between blocks and keeps a soft line break', () => {
    const out = editorToRichText(doc(p(t('a'), { type: 'hardBreak' }, t('b')), p(t('c'))))
    expect(out).toBe('a\nb\n\nc')
  })
  it('draws nothing for the placeholder stored with a file-only comment', () => {
    expect(parseRichText(ZWSP)).toEqual([])
  })
  it('leaves double underscores inside a word alone', () => {
    expect(firstLine('snake__case__name')).toEqual([{ t: 'text', v: 'snake__case__name' }])
  })
})
