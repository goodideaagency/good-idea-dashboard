'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

// A card with a plain title, a caret and no box. Click the title to fold it. It also opens and
// scrolls into view when a quick chip ("Files 4") above it is clicked.
export function PPSection({
  id,
  title,
  count,
  aside,
  defaultOpen = true,
  className = '',
  children,
}: {
  id: string
  title: string
  count?: string | number
  aside?: ReactNode
  defaultOpen?: boolean
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const onJump = (e: Event) => {
      if ((e as CustomEvent).detail !== id) return
      setOpen(true)
      setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30)
    }
    window.addEventListener('pp-jump', onJump)
    return () => window.removeEventListener('pp-jump', onJump)
  }, [id])

  return (
    <section ref={ref} id={id} className={`pp-card${open ? '' : ' pp-folded'} ${className}`}>
      <div
        className="pp-lbl pp-chd"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button, a, input, select, textarea, form')) return
          setOpen((o) => !o)
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOpen((o) => !o)
          }
        }}
      >
        <span className="pp-lt">
          <i className="pp-chev2">
            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </i>
          <span>
            {title}
            {count !== undefined && count !== '' && <span className="pp-cnt">{count}</span>}
          </span>
        </span>
        {aside}
      </div>
      <div className="pp-cb">{children}</div>
    </section>
  )
}
