'use client'

// "Template: <name> v" on a service's tab: which form, checklist or audit the service uses.

import { useEffect, useState } from 'react'
import { Editable } from './editable'

export type PickOption = { id: string; name: string; uses: number }

export function TemplatePicker({
  name,
  onName,
  also,
  options,
  currentId,
  busy,
  onUse,
  onCopy,
  onNew,
  onNone,
}: {
  name: string | null // null: the service uses none
  onName: (v: string) => void
  also: string[] // other services using the same template
  options: PickOption[]
  currentId: string | null
  busy?: boolean
  onUse: (id: string) => void
  onCopy: () => void
  onNew: () => void
  onNone: () => void
}) {
  const [at, setAt] = useState<{ top: number; left: number } | null>(null)

  useEffect(() => {
    if (!at) return
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.slash, .pick')) return
      setAt(null)
    }
    document.addEventListener('mousedown', close)
    window.addEventListener('wheel', close, true)
    window.addEventListener('touchmove', close, true)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('wheel', close, true)
      window.removeEventListener('touchmove', close, true)
    }
  }, [at])

  const choose = (run: () => void) => () => {
    setAt(null)
    run()
  }
  const item = (label: string, run: () => void, tick = '', sub = '') => (
    <button type="button" role="menuitem" key={label + tick + sub} className="o" onClick={choose(run)}>
      <span className="tick">{tick}</span>
      {label}
      {sub && <span className="sub">{sub}</span>}
    </button>
  )

  return (
    <div className="used">
      <span className="k">Template</span>
      {name === null ? (
        <span className="tname none">None</span>
      ) : (
        <Editable className="tname" value={name} data-ph="Name" aria-label="Template name" onText={onName} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())} />
      )}
      <button
        type="button"
        className="pick"
        title="Choose a template"
        aria-label="Choose a template"
        aria-expanded={at !== null}
        disabled={busy}
        onClick={(e) => {
          const r = e.currentTarget.parentElement?.querySelector('.tname')?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect()
          const below = e.currentTarget.getBoundingClientRect().bottom + 6
          const height = Math.min(440, 32 * (options.length + 3) + 24)
          setAt(at ? null : { top: Math.max(8, Math.min(below, window.innerHeight - height - 8)), left: r.left })
        }}
      >
        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
          <path d="M5 8h14l-7 8z" />
        </svg>
      </button>
      {also.length > 0 && (
        <>
          <span className="k also">Also used by</span>
          {also.map((label) => (
            <span key={label} className="tagx">
              {label}
            </span>
          ))}
        </>
      )}
      {at && (
        <div role="menu" className="slash show pickmenu" style={{ position: 'fixed', top: at.top, left: at.left }}>
          {options.map((o) =>
            item(o.name || 'Untitled', () => o.id !== currentId && onUse(o.id), o.id === currentId ? '✓' : '', `${o.uses} ${o.uses === 1 ? 'service' : 'services'}`)
          )}
          <div className="sep" />
          {also.length > 0 && item('Make a separate copy', onCopy)}
          {item('Start a new one', onNew)}
          {name !== null && item('None', onNone)}
        </div>
      )}
    </div>
  )
}
