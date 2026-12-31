'use client'

import { useState, useTransition, type ReactNode } from 'react'
import Link from 'next/link'

// The admin-only sections under an agency's projects. Credits, subscriptions and login links use the
// same actions and forms as the live admin. Archiving is the team workspace's own action.

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className={`sec${open ? '' : ' shut'}`}>
      <div className="sech" role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen((o) => !o)} onKeyDown={(e) => { if (e.key === 'Enter') setOpen((o) => !o) }}>
        <span className="lt">
          <span className="caret"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden><path d="M5.5 8.5h13L12 16z" /></svg></span>
          {title}
          {count !== undefined && <span className="cnt">{count}</span>}
        </span>
        <span className="adm">Admin only</span>
      </div>
      <div className="secb">{children}</div>
    </section>
  )
}

export function AgencySections({
  agencyId, agencyName, billing, canAct, archived, sendLink, archive,
}: {
  agencyId: string
  agencyName: string
  billing: {
    monthly: string
    credits: number
    nextExpiry: string | null
    stripeCustomerId: string | null
    logins: { userId: string; email: string }[]
  }
  canAct: boolean // also an admin of the live admin area, which owns these actions
  archived: boolean
  sendLink: (formData: FormData) => void | Promise<void>
  archive: (formData: FormData) => void | Promise<void>
}) {
  const [pending, start] = useTransition()
  return (
    <>
      <Section title="Billing and credits">
        <div className="kv"><span className="k">Monthly recurring</span><span className="v">{billing.monthly}</span></div>
        <div className="kv"><span className="k">Credits left</span><span className="v">{billing.credits} credits</span></div>
        <div className="kv"><span className="k">Next expiry</span><span className="v">{billing.nextExpiry ?? '—'}</span></div>
        <div className="kv"><span className="k">Stripe customer</span><span className="v mono">{billing.stripeCustomerId ?? '—'}</span></div>
        {canAct && (
          <div className="acts">
            <Link className="btn-o" href={`/admin/agencies/${agencyId}`}>Grant credits</Link>
            <Link className="btn-o" href={`/admin/agencies/${agencyId}`}>Attach Stripe subscription</Link>
          </div>
        )}
      </Section>
      <Section title="Logins" count={billing.logins.length}>
        {billing.logins.map((l) => (
          <div key={l.userId} className="lg">
            <span>{l.email}</span>
            {canAct && (
              <form action={sendLink}>
                <input type="hidden" name="user_id" value={l.userId} />
                <input type="hidden" name="agency_id" value={agencyId} />
                <button type="submit" className="btn-o sm">Send login link</button>
              </form>
            )}
          </div>
        ))}
      </Section>
      {!archived && (
        <div className="foot">
          <button
            type="button"
            className="btn-o danger"
            disabled={pending}
            onClick={() => {
              if (!window.confirm(`Archive ${agencyName}? They'll be hidden from the agencies list until you unarchive them. Nothing in Stripe or their login access is touched.`)) return
              const fd = new FormData()
              fd.set('agency_id', agencyId)
              fd.set('archived', 'true')
              start(() => archive(fd))
            }}
          >
            {pending ? 'Archiving…' : 'Archive agency'}
          </button>
        </div>
      )}
    </>
  )
}
