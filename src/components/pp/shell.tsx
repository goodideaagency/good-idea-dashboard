'use client'

import './pp.generated.css'
import './pp.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'

// The frame of the team project page, built to the approved mockup:
//   - a header that stays at the top of the screen. Over the first 44px of scrolling it folds the
//     page map away, shrinks the title and fades the small labels (one smooth 0 to 1 value),
//   - the working column on the left,
//   - one comment pane on the right that runs from the header to the bottom of the screen.
export function PPShell({
  header,
  left,
  right,
  message,
}: {
  header: ReactNode
  left: ReactNode
  right: ReactNode
  message?: { kind: 'ok' | 'err'; text: string } | null
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const root = rootRef.current
    const head = headRef.current
    if (!root || !head) return
    const apply = () => {
      const p = Math.min(1, Math.max(0, window.scrollY / 44))
      root.style.setProperty('--pp-p', p.toFixed(3))
      root.style.setProperty('--pp-hh', head.offsetHeight + 'px')
      // Judged on the work column alone, so the header shrinking cannot flip the answer.
      const work = root.querySelector<HTMLElement>('.pp-leftcol')
      root.classList.toggle('pp-long', !!work && work.offsetHeight + 120 > window.innerHeight)
    }
    apply()
    window.addEventListener('scroll', apply, { passive: true })
    window.addEventListener('resize', apply)
    const ro = new ResizeObserver(apply)
    ro.observe(head)
    const work = root.querySelector('.pp-leftcol')
    if (work) ro.observe(work) // sections open and close
    if (document.fonts?.ready) document.fonts.ready.then(apply)
    return () => {
      window.removeEventListener('scroll', apply)
      window.removeEventListener('resize', apply)
      ro.disconnect()
    }
  }, [])

  return (
    <div ref={rootRef} className="pp">
      <header ref={headRef} className="pp-head">
        {header}
      </header>
      <div className="pp-pagebody">
        <div className="pp-leftcol">
          <div className="pp-left">{left}</div>
        </div>
        <aside className="pp-conv">{right}</aside>
      </div>
      {message && <Flash key={message.text} kind={message.kind} text={message.text} />}
    </div>
  )
}

// A short message at the top of the screen ("Internal status updated.") that goes away by itself
// and takes the ?saved=… part out of the address so a reload does not show it again.
function Flash({ kind, text }: { kind: 'ok' | 'err'; text: string }) {
  const [shown, setShown] = useState(true)
  useEffect(() => {
    const t = setTimeout(() => {
      setShown(false)
      window.history.replaceState(null, '', window.location.pathname)
    }, kind === 'err' ? 9000 : 4500)
    return () => clearTimeout(t)
  }, [kind, text])
  if (!shown) return null
  return (
    <div className="pp-flashwrap" role={kind === 'err' ? 'alert' : 'status'}>
      <div className={`pp-banner ${kind === 'err' ? 'pp-err' : 'pp-ok'}`}>{text}</div>
    </div>
  )
}

// One of the small counts above the properties. Clicking it opens that section and scrolls to it.
export function QuickChip({ target, icon, label, value }: { target: string; icon: ReactNode; label: string; value: string | number }) {
  return (
    <button type="button" className="pp-qchip" onClick={() => window.dispatchEvent(new CustomEvent('pp-jump', { detail: target }))}>
      {icon}
      {label} <b>{value}</b>
    </button>
  )
}
