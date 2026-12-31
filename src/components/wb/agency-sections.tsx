'use client'

// The Super Admin sections under an agency's projects: billing, credits and logins on the agency;
// services and deletion on one of its accounts.

import { useState, useTransition, type ReactNode } from 'react'
import {
  attachSubscription, changeSubscription, deleteAccount, grantCredits, makeLoginLink,
} from '@/app/team/(workspace)/agencies/actions'
import { setReferrer } from '@/app/team/(workspace)/affiliates/actions'
import type { AccountService } from '@/lib/team-admin'
import { formatMoney } from '@/lib/mrr'
import { Drawer, Field, LinkModal, useNote } from './admin-dialogs'

const GOOD = new Set(['active', 'trialing', 'paid'])
const BAD = new Set(['past_due', 'unpaid', 'incomplete', 'canceled', 'uncollectible'])
const Status = ({ value }: { value: string }) => (
  <span className={`pill l ${GOOD.has(value) ? 'green' : BAD.has(value) ? 'red' : 'gray'}`}>{value.replace(/_/g, ' ')}</span>
)
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })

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
  agencyId, agencyName, billing, accounts, archived, viewAs, archive,
}: {
  agencyId: string
  agencyName: string
  billing: {
    monthly: string
    credits: number
    nextExpiry: string | null
    stripeCustomerId: string | null
    creditPlans: { name: string; status: string }[]
    referral: { affiliateId: string; from: string }
    affiliates: { id: string; name: string; code: string }[]
    logins: { userId: string; email: string; team: boolean }[]
  }
  accounts: { id: string; name: string }[]
  archived: boolean
  viewAs: (formData: FormData) => void | Promise<void>
  archive: (formData: FormData) => void | Promise<void>
}) {
  const [busy, start] = useTransition()
  const [form, setForm] = useState<'grant' | 'attach' | 'referrer' | null>(null)
  const [account, setAccount] = useState('')
  const [error, setError] = useState('')
  const [link, setLink] = useState<{ link: string; email: string } | null>(null)
  const [note, setNote] = useNote()

  const openForm = (f: 'grant' | 'attach' | 'referrer') => { setError(''); setAccount(''); setForm(f) }
  const submit = (job: typeof grantCredits) => (data: FormData) => {
    data.set('agency_id', agencyId)
    setError('')
    start(async () => {
      const result = await job(data)
      if (!result.ok) return setError(result.error)
      setForm(null)
      setNote(result.message)
    })
  }

  return (
    <>
      <Section title="Billing and credits">
        <div className="kv"><span className="k">Monthly recurring</span><span className="v">{billing.monthly}</span></div>
        {billing.creditPlans.map((p, i) => (
          <div key={i} className="kv"><span className="k">Credit plan</span><span className="v">{p.name} <Status value={p.status} /></span></div>
        ))}
        <div className="kv"><span className="k">Credits left</span><span className="v">{billing.credits} credits</span></div>
        <div className="kv"><span className="k">Next expiry</span><span className="v">{billing.nextExpiry ?? '—'}</span></div>
        <div className="kv"><span className="k">Stripe customer</span><span className="v mono">{billing.stripeCustomerId ?? '—'}</span></div>
        {billing.affiliates.length > 0 && (
          <div className="kv">
            <span className="k">Referred by</span>
            <span className="v">{billing.affiliates.find((a) => a.id === billing.referral.affiliateId)?.name ?? '—'}</span>
          </div>
        )}
        <div className="acts">
          <button type="button" className="btn-o" onClick={() => openForm('grant')}>Grant credits</button>
          <button type="button" className="btn-o" onClick={() => openForm('attach')}>Attach Stripe subscription</button>
          {billing.affiliates.length > 0 && <button type="button" className="btn-o" onClick={() => openForm('referrer')}>Set referrer</button>}
        </div>
      </Section>
      <Section title="Logins" count={billing.logins.length}>
        {billing.logins.map((l) => (
          <div key={l.userId} className="lg">
            <span>{l.email}</span>
            {/* One of our own team's logins cannot be opened or sent a link from here. */}
            {!l.team && (
              <span style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn-o sm" disabled={busy} onClick={() => start(async () => {
                  const result = await makeLoginLink(l.userId)
                  if (!result.ok) return setNote(result.error)
                  setLink(result)
                })}>Send login link</button>
                <form action={viewAs}>
                  <input type="hidden" name="user_id" value={l.userId} />
                  <button type="submit" className="btn-o sm">Impersonate</button>
                </form>
              </span>
            )}
          </div>
        ))}
      </Section>
      {!archived && (
        <div className="foot">
          <button
            type="button"
            className="btn-o danger"
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Archive ${agencyName}? They'll be hidden from the agencies list until you unarchive them. Nothing in Stripe or their login access is touched.`)) return
              const fd = new FormData()
              fd.set('agency_id', agencyId)
              start(() => archive(fd))
            }}
          >
            Archive agency
          </button>
        </div>
      )}

      {form === 'grant' && (
        <Drawer title="Grant credits" submit="Grant credits" busy={busy} error={error} onClose={() => setForm(null)} onSubmit={submit(grantCredits)}>
          <Field label="Credits"><input className="inp" name="amount" type="number" min={1} step={1} required autoFocus /></Field>
          <Field label="Expiration">
            <select className="inp" name="expires" defaultValue="60">
              <option value="60">Expires in 60 days</option>
              <option value="never">Never expires</option>
            </select>
          </Field>
          <Field label="Paid Stripe invoice ID"><input className="inp" name="invoice_id" required placeholder="in_..." autoComplete="off" /></Field>
          <Field label="Note in their credit history"><input className="inp" name="note" placeholder="Credit pack purchase" autoComplete="off" /></Field>
        </Drawer>
      )}
      {form === 'attach' && (
        <Drawer title="Attach Stripe subscription" submit="Attach" busy={busy} error={error} onClose={() => setForm(null)} onSubmit={submit(attachSubscription)}>
          <Field label="Stripe subscription ID"><input className="inp" name="subscription_id" required placeholder="sub_..." autoFocus autoComplete="off" /></Field>
          <Field label="Account">
            <select className="inp" name="account_id" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">New account</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
          {!account && (
            <>
              <Field label="Business name"><input className="inp" name="name" required autoComplete="off" /></Field>
              <Field label="Website (optional)"><input className="inp" name="website" autoComplete="off" /></Field>
            </>
          )}
        </Drawer>
      )}
      {form === 'referrer' && (
        <Drawer title="Set referrer" submit="Save" busy={busy} error={error} onClose={() => setForm(null)} onSubmit={submit(setReferrer)}>
          <Field label="Affiliate">
            <select className="inp" name="affiliate_id" defaultValue={billing.referral.affiliateId}>
              <option value="">None</option>
              {billing.affiliates.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.code})</option>)}
            </select>
          </Field>
          <Field label="Count fees collected from">
            <input className="inp" type="date" name="referred_on" defaultValue={billing.referral.from || new Date().toISOString().slice(0, 10)} />
          </Field>
        </Drawer>
      )}
      {link && <LinkModal title="Login link" email={link.email} link={link.link} onClose={() => setLink(null)} />}
      {note}
    </>
  )
}

export function AccountSections({ account, services }: {
  account: { id: string; name: string }
  services: AccountService[]
}) {
  const [busy, start] = useTransition()
  const [note, setNote] = useNote()

  const change = (subscriptionId: string, cancel: boolean) => {
    if (cancel && !window.confirm('Cancel this subscription? It stays active until the end of the current billing period, then stops. You can undo this any time before then.')) return
    start(async () => {
      const result = await changeSubscription(account.id, subscriptionId, cancel)
      setNote(result.ok ? result.message : result.error)
    })
  }

  const remove = () => {
    const live = services.filter((s) => s.status === 'active' || s.status === 'trialing')
    const billing = live.length
      ? ` ${live.length} active subscription${live.length === 1 ? '' : 's'} (${live.map((s) => s.name).join(', ')}) will be unlinked, not canceled, and keep billing the agency.`
      : ''
    if (!window.confirm(`Permanently delete "${account.name}"? Its projects, comments and files are deleted with it. This cannot be undone.${billing}`)) return
    start(async () => {
      const result = await deleteAccount(account.id)
      if (result && !result.ok) setNote(result.error)
    })
  }

  return (
    <>
      <Section title="Services" count={services.length}>
        <div className="wb wb-svc">
          {!services.length && <div className="empty">No services yet.</div>}
          {services.map((s, i) => {
            const live = s.status === 'active' || s.status === 'trialing'
            return (
              <div key={s.subscriptionId ?? i} className="svc">
                <div className="svch">
                  <span className="nm">{s.name}</span>
                  <Status value={s.status} />
                  <span className="sp" />
                  {s.subscriptionId && live && (s.cancels ? (
                    <>
                      <span>Cancels{s.periodEnd ? ` on ${day(s.periodEnd)}` : ' at period end'}</span>
                      <button type="button" className="btn-line" disabled={busy} onClick={() => change(s.subscriptionId!, false)}>Keep subscription</button>
                    </>
                  ) : (
                    <button type="button" className="btn-line danger" disabled={busy} onClick={() => change(s.subscriptionId!, true)}>Cancel subscription</button>
                  ))}
                </div>
                {s.subscriptionId && <div className="sid">{s.subscriptionId}</div>}
                {s.txns.length === 0 ? (
                  <div className="empty">No transactions yet.</div>
                ) : (
                  <table>
                    <thead><tr><th>Date</th><th>Amount</th><th>Status</th><th className="r">Invoice</th></tr></thead>
                    <tbody>
                      {s.txns.map((t) => (
                        <tr key={t.id}>
                          <td>{day(t.date)}</td>
                          <td>{formatMoney(t.amount)}</td>
                          <td><Status value={t.status} /></td>
                          <td className="r">{t.url ? <a href={t.url} target="_blank" rel="noreferrer">{t.number ?? 'View'}</a> : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )
          })}
        </div>
      </Section>
      <div className="foot">
        <button type="button" className="btn-o danger" disabled={busy} onClick={remove}>Delete account</button>
      </div>
      {note}
    </>
  )
}
