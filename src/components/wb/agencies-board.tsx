'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { PageFrame } from '@/components/page-frame'
import { formatMoney } from '@/lib/mrr'
import { backfillMetadata, createAgency, syncAmounts } from '@/app/team/(workspace)/agencies/actions'
import { Drawer, Field, LinkModal, useNote } from './admin-dialogs'

export type AgencyRow = {
  id: string
  name: string
  accounts: number
  open: number
  activeSubscriptions?: number
  mrrCents?: number
}

export function AgenciesBoard({ rows, totals }: {
  rows: AgencyRow[]
  // Only for a Super Admin, who also gets the money columns and the buttons.
  totals: { activeSubscriptions: number; agencies: number; pendingCancellation: number; mrrCents: number } | null
}) {
  const router = useRouter()
  const adding = useSearchParams().get('new') === '1' && !!totals
  const [error, setError] = useState('')
  const [made, setMade] = useState<{ link: string; email: string; name: string } | null>(null)
  const [busy, start] = useTransition()
  const [note, setNote] = useNote()

  const close = () => { setError(''); router.replace('/team/agencies', { scroll: false }) }

  const add = (data: FormData) =>
    start(async () => {
      const result = await createAgency(data)
      if (!result.ok) return setError(result.error)
      setMade({ link: result.link, email: result.email, name: String(data.get('name')) })
      close()
    })

  const run = (job: typeof syncAmounts) =>
    start(async () => {
      const result = await job()
      setNote(result.ok ? result.message : result.error)
    })

  const cards = totals && ([
    ['Active subscriptions', totals.activeSubscriptions],
    ['Agencies', totals.agencies],
    ['Pending cancellation', totals.pendingCancellation],
    ['MRR', formatMoney(totals.mrrCents)],
  ] as const)

  return (
    <PageFrame
      title="Agencies"
      actions={totals && (
        <div className="wb">
          <button type="button" className="btn-new" onClick={() => router.replace('/team/agencies?new=1', { scroll: false })}>+ New agency</button>
        </div>
      )}
    >
      <div className="wb wb-work wb-adm">
        {cards && (
          <>
            <div className="cards">
              {cards.map(([k, n]) => (
                <div key={k} className="card"><div className="k">{k}</div><div className="n">{n}</div></div>
              ))}
            </div>
            <div className="bar">
              <button type="button" className="btn-line" disabled={busy} onClick={() => run(syncAmounts)}>Sync MRR</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => run(backfillMetadata)}>Backfill Stripe metadata</button>
            </div>
          </>
        )}
        <table>
          <thead>
            <tr>
              <th>Agency</th><th>Accounts</th><th>Open projects</th>
              {totals && (<><th>Active subscriptions</th><th className="r">Monthly</th></>)}
            </tr>
          </thead>
          <tbody>
            {!rows.length && <tr className="empty"><td colSpan={totals ? 5 : 3}>No agencies yet.</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className="item" onClick={() => router.push(`/team/agencies/${r.id}`)}>
                <td><Link href={`/team/agencies/${r.id}`} className="ttl">{r.name}</Link></td>
                <td>{r.accounts}</td>
                <td>{r.open}</td>
                {totals && (<><td>{r.activeSubscriptions}</td><td className="r">{formatMoney(r.mrrCents ?? 0)}/mo</td></>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding && (
        <Drawer title="New agency" submit="Create agency" busy={busy} error={error} onClose={close} onSubmit={add}>
          <Field label="Agency name"><input className="inp" name="name" required autoFocus autoComplete="off" /></Field>
          <Field label="Owner email"><input className="inp" name="email" type="email" required autoComplete="off" /></Field>
        </Drawer>
      )}
      {made && <LinkModal title={`${made.name} created`} email={made.email} link={made.link} onClose={() => setMade(null)} />}
      {note}
    </PageFrame>
  )
}
