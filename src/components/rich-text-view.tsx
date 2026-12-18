import { Fragment } from 'react'
import { parseRichText, type Inline } from '@/lib/rich-text'

// Draws a comment or note. Plain text goes in, ordinary React elements come out: there is no HTML
// string anywhere, so nothing a person types can run as code.
function InlineView({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        switch (p.t) {
          case 'b':
            return <strong key={i}>{p.v}</strong>
          case 'i':
            return <em key={i}>{p.v}</em>
          case 'a':
            return (
              <a
                key={i}
                href={p.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="break-all text-blue-700 underline underline-offset-2"
              >
                {p.v}
              </a>
            )
          default:
            return <Fragment key={i}>{p.v}</Fragment>
        }
      })}
    </>
  )
}

export function RichTextView({ text }: { text: string }) {
  const blocks = parseRichText(text)
  return (
    <div className="space-y-2 text-sm leading-relaxed text-gray-900 [overflow-wrap:anywhere]">
      {blocks.map((b, i) =>
        b.type === 'ul' ? (
          <ul key={i} className="list-disc space-y-0.5 pl-5">
            {b.items.map((item, j) => (
              <li key={j}>
                <InlineView parts={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i}>
            {b.lines.map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <InlineView parts={line} />
              </Fragment>
            ))}
          </p>
        )
      )}
    </div>
  )
}
