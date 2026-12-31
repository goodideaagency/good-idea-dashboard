'use client'

// The side panel and pop-up used by the Super Admin forms, styled like the Team page's.

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import './board.css'
import './board.generated.css'
import './admin.css'

function useEscape(close: () => void) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [close])
}

export function Drawer({ title, submit, busy, error, onClose, onSubmit, children }: {
  title: string
  submit: string
  busy: boolean
  error: string
  onClose: () => void
  onSubmit: (data: FormData) => void
  children: ReactNode
}) {
  useEscape(onClose)
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    onSubmit(new FormData(e.currentTarget))
  }
  return (
    <div className="wb wb-tm">
      <div className="veil show" onClick={onClose} />
      <form className="drawer show" role="dialog" aria-modal="true" aria-label={title} onSubmit={send}>
        <div className="dhead">
          <h2>{title}</h2>
          <button type="button" className="x" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div className="dbody">
          {error && <div className="err" style={{ margin: '0 0 20px' }} role="alert">{error}</div>}
          {children}
        </div>
        <div className="dfoot">
          <span className="sp" />
          <button type="button" className="btn-s" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-go" disabled={busy}>{submit}</button>
        </div>
      </form>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="fl"><span className="lb">{label}</span>{children}</label>
}

// A one-time link the admin copies and sends themselves.
export function LinkModal({ title, email, link, onClose }: { title: string; email: string; link: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  useEscape(onClose)
  return (
    <div className="wb wb-tm">
      <div className="veil top show" />
      <div className="modal show" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <p>Copy this link and send it to {email}. It works once.</p>
        <input className="inp" readOnly value={link} onFocus={(e) => e.target.select()} style={{ marginBottom: 20 }} />
        <div className="acts">
          <button type="button" className="btn-s" onClick={onClose}>Done</button>
          <button type="button" className="btn-go" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </div>
    </div>
  )
}

// A short message that clears itself.
export function useNote() {
  const [note, setNote] = useState('')
  useEffect(() => {
    if (!note) return
    const t = window.setTimeout(() => setNote(''), 3000)
    return () => window.clearTimeout(t)
  }, [note])
  return [note ? <div key="note" className="wb"><div className="note-ok" role="status">{note}</div></div> : null, setNote] as const
}
