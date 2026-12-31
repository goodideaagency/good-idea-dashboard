// A tiny, safe formatter for comments and notes. The text is stored as plain text with a little
// structure:
//   - blank line        starts a new paragraph
//   - lines starting "- " (or "• ") make a bullet list, "1. " a numbered list; two leading spaces
//     per level indent an item
//   - **bold**, *italic*, __underline__
//   - http(s) links become clickable, and [words](https://…) makes a named link
// It returns a plain data structure that React draws as ordinary elements. It NEVER produces HTML
// strings, so there is nothing to inject: no script, no style, no images, no other link types.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'b'; v: string; kids?: Inline[] }
  | { t: 'i'; v: string; kids?: Inline[] }
  | { t: 'u'; v: string; kids?: Inline[] }
  | { t: 'a'; href: string; v: string; kids?: Inline[] }

export type ListLevel = { depth: number; ordered: boolean }

export type Block =
  | { type: 'p'; lines: Inline[][] }
  // `levels` is only there when items are indented or the two list kinds are mixed.
  | { type: 'ul' | 'ol'; items: Inline[][]; levels?: ListLevel[]; start?: number }

export const MAX_BODY_CHARS = 20000

// Invisible separator the editor puts between two touching formatted words.
export const ZWSP = '\u200B'

const TOKEN =
  /(\[[^\]\n]+\]\(https?:\/\/[^\s()]+\))|((?<![\w/])__(?=\S)(?:(?!__)[^\n])+?(?<=\S)__(?!\w))|(\*\*\*[^*\n]+\*\*\*)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(https?:\/\/[^\s<>"'\u200B]+)/g
const TRAILING = /[.,;:!?)\]}]+$/

function safeHref(raw: string): { href: string; rest: string } | null {
  const rest = raw.match(TRAILING)?.[0] ?? ''
  const core = rest ? raw.slice(0, -rest.length) : raw
  try {
    const u = new URL(core)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return { href: u.toString(), rest }
  } catch {
    return null
  }
}

const plain = (parts: Inline[]) => parts.map((p) => p.v).join('')

// A formatted span, with whatever is formatted inside it.
function span(t: 'b' | 'i' | 'u', inner: string): Inline {
  const kids = parseInline(inner)
  if (kids.length === 1 && kids[0].t === 'text') return { t, v: inner }
  return { t, v: plain(kids), kids }
}

export function parseInline(line: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of line.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push({ t: 'text', v: line.slice(last, at) })
    const [full, named, underline, boldItalic, bold, italic, link] = m
    if (named) {
      const cut = full.lastIndexOf('](')
      const label = full.slice(1, cut)
      const parsed = safeHref(full.slice(cut + 2, -1))
      if (parsed) {
        // A link cannot hold another link: if the words are themselves an address, show them as text.
        const parsedLabel = parseInline(label)
        const kids: Inline[] = parsedLabel.some((k) => k.t === 'a') ? [{ t: 'text', v: label }] : parsedLabel
        const simple = kids.length === 1 && kids[0].t === 'text'
        out.push({ t: 'a', href: parsed.href, v: plain(kids), ...(simple ? {} : { kids }) })
      } else out.push({ t: 'text', v: full })
    } else if (underline) out.push(span('u', full.slice(2, -2)))
    else if (boldItalic) out.push({ t: 'b', v: full.slice(3, -3), kids: [{ t: 'i', v: full.slice(3, -3) }] })
    else if (bold) out.push(span('b', full.slice(2, -2)))
    else if (italic) out.push(span('i', full.slice(1, -1)))
    else if (link) {
      const parsed = safeHref(link)
      if (parsed) {
        out.push({ t: 'a', href: parsed.href, v: link.slice(0, link.length - parsed.rest.length) })
        if (parsed.rest) out.push({ t: 'text', v: parsed.rest })
      } else {
        out.push({ t: 'text', v: link })
      }
    }
    last = at + full.length
  }
  if (last < line.length) out.push({ t: 'text', v: line.slice(last) })
  return out
}

const LIST_ITEM = /^(\s*)([-•]|\d{1,3}\.)\s+/

export function parseRichText(source: string): Block[] {
  const text = source.slice(0, MAX_BODY_CHARS).replace(/\r\n?/g, '\n').trim()
  // A comment that is only an attached file has nothing to draw.
  if (!text.replaceAll(ZWSP, '').trim()) return []
  return text.split(/\n{2,}/).map((para): Block => {
    const lines = para.split('\n').filter((l) => l.trim() !== '')
    const marks = lines.map((l) => l.match(LIST_ITEM))
    if (lines.length > 0 && marks.every(Boolean)) {
      const levels = marks.map((m) => ({ depth: Math.floor(m![1].length / 2), ordered: /\d/.test(m![2]) }))
      const type = levels[0].ordered ? 'ol' : 'ul'
      const nested = levels.some((l) => l.depth !== levels[0].depth || l.ordered !== levels[0].ordered)
      const start = type === 'ol' ? Number.parseInt(marks[0]![2], 10) : 1
      return {
        type,
        items: lines.map((l) => parseInline(l.replace(LIST_ITEM, ''))),
        ...(nested ? { levels } : {}),
        ...(start !== 1 ? { start } : {}),
      }
    }
    return { type: 'p', lines: lines.map((l) => parseInline(l)) }
  })
}
