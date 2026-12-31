'use client'

import { useState, type ReactNode } from 'react'

// A headline with a caret and a count, no box. Click the headline to fold what is under it.
export function ProfileSection({ title, count, action, alerts, children }: { title: string; count?: number; action?: ReactNode; alerts?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <section className="ap-sec">
      <div className="ap-sh">
        <button type="button" className="ap-t" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden>
            <path d="M5.5 8.5h13L12 16z" />
          </svg>
          {title}
          {count !== undefined && <span className="ap-n">{count}</span>}
        </button>
        {action}
      </div>
      {alerts}
      <div hidden={!open}>{children}</div>
    </section>
  )
}
