'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CHEV } from './icons'

export type PaneItem = { id: string; day: string; dayLabel: string; text: string; hasFiles: boolean; node: ReactNode }

const SEARCH = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  </svg>
)
const FILTER = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <path d="M4 7h16M7 12h10M10 17h4" />
  </svg>
)
const CHECK = (
  <svg className="pp-ck2" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M5 12l5 5 9-10" />
  </svg>
)

// The right-hand comment pane: a header with search and filter, the messages grouped by day
// (click a day to fold it) with the newest at the bottom, and the writing box fixed under them.
export function CommentsPane({ items, composer, footer }: { items: PaneItem[]; composer: ReactNode; footer: ReactNode }) {
  const [filter, setFilter] = useState<'all' | 'files'>('all')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [menu, setMenu] = useState(false)
  const [shut, setShut] = useState<Record<string, boolean>>({})
  const listRef = useRef<HTMLOListElement>(null)
  const toolsRef = useRef<HTMLDivElement>(null)

  const q = query.trim().toLowerCase()
  const visible = useMemo(
    () => items.filter((i) => (filter === 'files' ? i.hasFiles : true) && (!q || i.text.toLowerCase().includes(q))),
    [items, filter, q]
  )

  // Start at the newest message, and stay there when a new one arrives.
  useEffect(() => {
    const l = listRef.current
    if (l) l.scrollTop = l.scrollHeight
  }, [items.length, filter, q])

  useEffect(() => {
    if (!menu) return
    const h = (e: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) setMenu(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [menu])

  let last = ''
  const rows: ReactNode[] = []
  for (const it of visible) {
    if (it.day !== last) {
      last = it.day
      const day = it.day
      rows.push(
        <li key={'d' + day} className={`pp-day${shut[day] ? ' pp-shut' : ''}`}>
          <button type="button" className="pp-daypill" onClick={() => setShut((s) => ({ ...s, [day]: !s[day] }))} aria-expanded={!shut[day]}>
            {it.dayLabel}
            {CHEV}
          </button>
        </li>
      )
    }
    // the page gave each message node its own key, so it can sit straight in the list
    if (!shut[it.day]) rows.push(it.node)
  }
  if (visible.length === 0) {
    rows.push(
      <li key="none" className="pp-none">
        {items.length === 0 ? 'No comments yet.' : 'No comments match.'}
      </li>
    )
  }

  return (
    <>
      <div className="pp-chead">
        <div className="pp-ct pp-lbl">
          <span>Comments</span>
        </div>
        <div className="pp-ctools" ref={toolsRef}>
          <button type="button" className={`pp-icb${searching ? ' pp-open' : ''}`} title="Search comments" aria-label="Search comments" onClick={() => setSearching((s) => !s)}>
            {SEARCH}
          </button>
          <button type="button" className={`pp-icb${menu ? ' pp-open' : ''}${filter !== 'all' ? ' pp-on' : ''}`} title="Filter comments" aria-label="Filter comments" onClick={() => setMenu((m) => !m)}>
            {FILTER}
          </button>
          <div className={`pp-smenu pp-fm${menu ? ' pp-show' : ''}`} role="menu">
            {(
              [
                ['all', 'All comments'],
                ['files', 'With files'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`pp-optbtn pp-o${filter === k ? ' pp-sel' : ''}`}
                onClick={() => {
                  setFilter(k)
                  setMenu(false)
                }}
              >
                <span>{label}</span>
                {CHECK}
              </button>
            ))}
          </div>
        </div>
      </div>
      {searching && (
        <div className="pp-csearch">
          <input type="text" placeholder="Search comments" autoComplete="off" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      )}
      <ol ref={listRef} className="pp-list">
        {rows}
      </ol>
      <div className="pp-composer">
        {composer}
        <div className="pp-cfoot">{footer}</div>
      </div>
    </>
  )
}
