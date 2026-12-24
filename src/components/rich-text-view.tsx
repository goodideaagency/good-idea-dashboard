import { Fragment, type ReactNode } from 'react'
import { parseRichText, type Block, type Inline } from '@/lib/rich-text'

// Draws a comment or note. Plain text goes in, ordinary React elements come out: there is no HTML
// string anywhere, so nothing a person types can run as code.
function InlineView({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        const inner: ReactNode = p.t !== 'text' && p.kids ? <InlineView parts={p.kids} /> : p.v
        switch (p.t) {
          case 'b':
            return <strong key={i}>{inner}</strong>
          case 'i':
            return <em key={i}>{inner}</em>
          case 'u':
            return <u key={i}>{inner}</u>
          case 'a':
            return (
              <a
                key={i}
                href={p.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="break-all text-blue-700 underline underline-offset-2"
              >
                {inner}
              </a>
            )
          default:
            return <Fragment key={i}>{p.v}</Fragment>
        }
      })}
    </>
  )
}

type ListBlock = Extract<Block, { type: 'ul' | 'ol' }>

// Draws the items from `from` that sit at `depth`, each with anything indented under it.
function ListView({ block, from, to, depth }: { block: ListBlock; from: number; to: number; depth: number }) {
  const levelOf = (i: number) => block.levels?.[i] ?? { depth: 0, ordered: block.type === 'ol' }
  const rows: ReactNode[] = []
  let i = from
  while (i < to) {
    let next = i + 1
    while (next < to && levelOf(next).depth > depth) next++
    rows.push(
      <li key={i}>
        <InlineView parts={block.items[i]} />
        {next > i + 1 && <ListView block={block} from={i + 1} to={next} depth={depth + 1} />}
      </li>,
    )
    i = next
  }
  return levelOf(from).ordered ? (
    <ol className="list-decimal space-y-0.5 pl-5" start={depth === 0 ? block.start : undefined}>
      {rows}
    </ol>
  ) : (
    <ul className="list-disc space-y-0.5 pl-5">{rows}</ul>
  )
}

export function RichTextView({ text }: { text: string }) {
  const blocks = parseRichText(text)
  return (
    <div className="space-y-2 text-sm leading-relaxed text-gray-900 [overflow-wrap:anywhere]">
      {blocks.map((b, i) =>
        b.type === 'p' ? (
          <p key={i}>
            {b.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <InlineView parts={line} />
              </Fragment>
            ))}
          </p>
        ) : (
          <ListView key={i} block={b} from={0} to={b.items.length} depth={0} />
        ),
      )}
    </div>
  )
}
