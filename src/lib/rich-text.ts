// A tiny, safe formatter for comments and notes. People type plain text with a little structure:
//   - blank line        starts a new paragraph
//   - lines starting "- " (or "• ") make a bullet list
//   - **bold**, *italic*
//   - http(s) links become clickable
// It returns a plain data structure that React draws as ordinary elements. It NEVER produces HTML
// strings, so there is nothing to inject: no script, no style, no images, no other link types.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'b'; v: string }
  | { t: 'i'; v: string }
  | { t: 'a'; href: string; v: string }

export type Block =
  | { type: 'p'; lines: Inline[][] }
  | { type: 'ul'; items: Inline[][] }

export const MAX_BODY_CHARS = 20000

const TOKEN = /(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(https?:\/\/[^\s<>"']+)/g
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

export function parseInline(line: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of line.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (at > last) out.push({ t: 'text', v: line.slice(last, at) })
    const [full, bold, italic, link] = m
    if (bold) out.push({ t: 'b', v: full.slice(2, -2) })
    else if (italic) out.push({ t: 'i', v: full.slice(1, -1) })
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

const BULLET = /^\s*[-•]\s+/

export function parseRichText(source: string): Block[] {
  const text = source.slice(0, MAX_BODY_CHARS).replace(/\r\n?/g, '\n').trim()
  if (!text) return []
  return text.split(/\n{2,}/).map((para): Block => {
    const lines = para.split('\n').filter((l) => l.trim() !== '')
    if (lines.length > 0 && lines.every((l) => BULLET.test(l))) {
      return { type: 'ul', items: lines.map((l) => parseInline(l.replace(BULLET, ''))) }
    }
    return { type: 'p', lines: lines.map((l) => parseInline(l)) }
  })
}
