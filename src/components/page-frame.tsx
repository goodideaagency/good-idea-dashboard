'use client'

import './page-frame.css'
import Link from 'next/link'
import { useEffect, useRef, type ReactNode } from 'react'

export type Crumb = { label: string; href?: string }
export type HeaderField = { label: string; value: ReactNode }

// A full-width page with the team workspace's header: page map, title, optional fields or buttons on
// the right. Pass `side` for a second column that runs the full height of the screen (comments).
export function PageFrame({
  title,
  crumbs = [],
  fields = [],
  actions,
  side,
  narrow = false,
  children,
}: {
  title: ReactNode
  crumbs?: Crumb[]
  fields?: HeaderField[]
  actions?: ReactNode
  side?: ReactNode
  // One centred column, title included: the pages where an agency fills something in.
  narrow?: boolean
  children: ReactNode
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const root = rootRef.current
    const head = headRef.current
    if (!root || !head) return
    const apply = () => {
      root.style.setProperty('--pg-p', '1')
      const small = head.offsetHeight
      root.style.setProperty('--pg-p', '0')
      const full = head.offsetHeight
      // Shrink no faster than the page scrolls, so no gap opens under a header that folds a lot.
      const p = Math.min(1, Math.max(0, window.scrollY / Math.max(44, full - small)))
      root.style.setProperty('--pg-p', p.toFixed(3))
      const now = head.offsetHeight
      // What the header gives up by shrinking stays as space under it, so the page does not get
      // shorter and jump while you scroll.
      head.style.marginBottom = `${Math.max(0, full - now)}px`
      root.style.setProperty('--pg-hh', `${now}px`)
    }
    apply()
    window.addEventListener('scroll', apply, { passive: true })
    window.addEventListener('resize', apply)
    const observer = new ResizeObserver(apply)
    observer.observe(head)
    if (document.fonts?.ready) document.fonts.ready.then(apply)
    return () => {
      window.removeEventListener('scroll', apply)
      window.removeEventListener('resize', apply)
      observer.disconnect()
    }
  }, [])

  return (
    <div ref={rootRef} className={narrow ? 'pg pg-narrow' : 'pg'}>
      <header ref={headRef} className="pg-head">
        <div className="pg-heading">
          {crumbs.length > 0 && (
            <nav aria-label="Breadcrumb" className="pg-crumbs">
              {crumbs.map((c, i) => (
                <span key={c.label}>
                  {i > 0 && <span className="pg-sep">/</span>}
                  {c.href ? <Link href={c.href}>{c.label}</Link> : <span className="pg-here">{c.label}</span>}
                </span>
              ))}
            </nav>
          )}
          <h1 className="pg-title">{title}</h1>
        </div>
        {fields.length > 0 && (
          <div className="pg-meta">
            {fields.map((f) => (
              <div key={f.label} className="pg-fld">
                <span className="pg-k">{f.label}</span>
                <div className="pg-v">{f.value}</div>
              </div>
            ))}
          </div>
        )}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {side ? (
        <div className="pg-split">
          <div className="pg-left">{children}</div>
          <aside className="pg-side">{side}</aside>
        </div>
      ) : (
        <div className="pg-body">{children}</div>
      )}
    </div>
  )
}
