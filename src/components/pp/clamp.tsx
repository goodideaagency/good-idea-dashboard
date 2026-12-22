'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

const FADE = 72

// "Five rows, then the sixth fades out under a Show N more button". Used for the project details
// (fields) and the project updates. Rows can be any height: the box is cut after the fifth row
// plus a strip where the sixth fades.
export function Clamp({
  children,
  rows,
  noun,
  shown = 5,
}: {
  children: ReactNode
  rows: string // a CSS selector for one row, e.g. "li.pp-msg"
  noun: string // "update", "field"
  shown?: number
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [total, setTotal] = useState(0)

  const measure = useCallback(() => {
    const box = boxRef.current
    if (!box) return
    const list = box.querySelectorAll<HTMLElement>(rows)
    setTotal(list.length)
    if (list.length <= shown || open) box.style.maxHeight = ''
    else box.style.maxHeight = list[shown].offsetTop + FADE + 'px'
  }, [rows, shown, open])

  useLayoutEffect(() => {
    measure()
  }, [measure, children])

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const mo = new MutationObserver(measure)
    mo.observe(box, { childList: true, subtree: true })
    window.addEventListener('resize', measure)
    if (document.fonts?.ready) document.fonts.ready.then(measure)
    return () => {
      mo.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [measure])

  const more = total - shown
  const collapsed = total > shown && !open
  const label = open ? `Show fewer ${noun}s` : `Show ${more} more ${noun}${more === 1 ? '' : 's'}`

  return (
    <div className={`pp-dwrap${collapsed ? ' pp-collapsed' : ''}`}>
      <div ref={boxRef} className="pp-dbox">
        {children}
      </div>
      {total > shown && (
        <>
          <div className="pp-dfade" />
          <button type="button" className={`pp-more${open ? ' pp-open' : ''}`} onClick={() => setOpen((o) => !o)}>
            <span>{label}</span>
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        </>
      )}
    </div>
  )
}
