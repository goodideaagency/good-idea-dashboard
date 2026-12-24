// Turns what was typed in the comment editor into the plain-text format in rich-text.ts, which is
// what gets stored.
import { ZWSP } from './rich-text'

export type EditorNode = {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: { type: string; attrs?: Record<string, unknown> }[]
  content?: EditorNode[]
}

const has = (n: EditorNode, mark: string) => n.marks?.some((m) => m.type === mark) ?? false
const hrefOf = (n: EditorNode): string | null => {
  const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href
  return typeof href === 'string' && /^https?:\/\//i.test(href) ? href : null
}

// One stretch of text with one set of styles. Spaces at the ends stay outside the markers.
function styled(n: EditorNode): string {
  const raw = n.text ?? ''
  const [, lead, core, trail] = raw.match(/^(\s*)([\s\S]*?)(\s*)$/)!
  if (!core) return raw
  let out = core
  if (has(n, 'italic')) out = `*${out}*`
  if (has(n, 'bold')) out = `**${out}**`
  if (has(n, 'underline')) out = `__${out}__`
  return lead + out + trail
}

const join = (parts: string[]) =>
  parts.reduce((all, p) => (/[*_)]$/.test(all) && /^[*_[]/.test(p) ? all + ZWSP + p : all + p), '')

function inline(nodes: EditorNode[] = []): string {
  const out: string[] = []
  let i = 0
  while (i < nodes.length) {
    const n = nodes[i]
    if (n.type === 'hardBreak') {
      out.push('\n')
      i++
      continue
    }
    const href = hrefOf(n)
    if (!href) {
      out.push(styled(n))
      i++
      continue
    }
    // Neighbouring pieces of one link become one link.
    const group: EditorNode[] = []
    while (i < nodes.length && hrefOf(nodes[i]) === href) group.push(nodes[i++])
    const words = group.map((g) => g.text ?? '').join('')
    const label = join(group.map(styled))
    if (words === href && label === words) out.push(href)
    else out.push(`[${label.replace(/\[/g, '(').replace(/\]/g, ')')}](${href.replace(/\(/g, '%28').replace(/\)/g, '%29')})`)
  }
  return join(out)
}

function list(node: EditorNode, depth: number): string[] {
  const ordered = node.type === 'orderedList'
  const first = typeof node.attrs?.start === 'number' ? node.attrs.start : 1
  return (node.content ?? []).flatMap((item, i) => {
    const text = (item.content ?? [])
      .filter((c) => c.type === 'paragraph')
      .map((c) => inline(c.content).replace(/\n/g, ' '))
      .join(' ')
    const nested = (item.content ?? []).filter((c) => c.type === 'bulletList' || c.type === 'orderedList')
    const marker = ordered ? `${first + i}.` : '-'
    return [`${'  '.repeat(depth)}${marker} ${text}`, ...nested.flatMap((c) => list(c, depth + 1))]
  })
}

export function editorToRichText(doc: EditorNode): string {
  return (doc.content ?? [])
    .map((block) => (block.type === 'bulletList' || block.type === 'orderedList' ? list(block, 0).join('\n') : inline(block.content)))
    .filter((s) => s.trim() !== '')
    .join('\n\n')
}
