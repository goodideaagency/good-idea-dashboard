'use client'

import { useState, useTransition } from 'react'
import { PageFrame } from '@/components/page-frame'
import { dismissIntake } from '@/app/team/(workspace)/agencies/actions'
import type { PendingIntake } from '@/lib/team-admin'
import { useNote } from './admin-dialogs'

const KIND: Record<string, string> = {
  managed_service_intake: 'Managed service intake',
  service_request: 'Service request',
  project_comment: 'Project comment',
}

export function IntakeList({ rows }: { rows: PendingIntake[] }) {
  const [busy, start] = useTransition()
  const [note, setNote] = useNote()
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpen((o) => {
    const next = new Set(o)
    if (!next.delete(id)) next.add(id)
    return next
  })
  return (
    <PageFrame title="Intake recovery">
      <div className="wb wb-work wb-adm">
        {!rows.length && <div className="nothing">Nothing pending.</div>}
        {rows.map((r) => (
          <div key={r.id} className={`rec${open.has(r.id) ? '' : ' shut'}`}>
            <div className="rech">
              <button type="button" className="rect" aria-expanded={open.has(r.id)} onClick={() => toggle(r.id)}>
                <span className="caret"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden><path d="M5.5 8.5h13L12 16z" /></svg></span>
                <span>
                  <span className="nm">{KIND[r.kind] ?? r.kind} — {r.agency} / {r.account}</span>
                  <span className="when">{new Date(r.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York' })}</span>
                </span>
              </button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => start(async () => {
                const result = await dismissIntake(r.id)
                setNote(result.ok ? result.message : result.error)
              })}>Dismiss</button>
            </div>
            <dl>
              {r.answers.map((a, i) => (
                <div key={i}><dt>{a.question}</dt><dd>{a.answer || '—'}</dd></div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {note}
    </PageFrame>
  )
}
