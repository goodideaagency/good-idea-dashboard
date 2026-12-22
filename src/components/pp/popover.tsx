'use client'

import { Children, useEffect, useRef, useState, type ReactNode } from 'react'

// A value you click to open a small menu under it (a status, a person). The menu's options are
// ordinary form buttons made by the page, so choosing one is a real server action and works
// without any extra code here. This only opens and closes the menu.
export function Popover({
  trigger,
  children,
  up = false,
  className = '',
  ariaLabel,
}: {
  trigger: ReactNode
  children: ReactNode
  up?: boolean
  className?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <span ref={ref} className={`pp-ssel${up ? ' pp-up' : ''} ${className}`}>
      <button type="button" className="pp-trig" aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel} onClick={() => setOpen((o) => !o)}>
        {/* The server hands this over as an unkeyed list; toArray gives each piece a key. */}
        {Children.toArray(trigger)}
      </button>
      {/* Close after the click has finished, so the form button inside is still there to submit. */}
      <div className={`pp-smenu${open ? ' pp-show' : ''}`} role="menu" onClick={() => setTimeout(() => setOpen(false), 0)}>
        {children}
      </div>
    </span>
  )
}
