'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PageFrame } from '@/components/page-frame'
import { createAffiliate, markStatementPaid, updateAffiliate } from '@/app/team/(workspace)/affiliates/actions'
import { Drawer, Field, useNote } from './admin-dialogs'

const MONTHS = [1, 2, 3, 4, 5, 6, 9, 12, 18, 24, 36]

export function AffiliateList({ rows }: {
  rows: { id: string; name: string; code: string; active: boolean; terms: string; referred: number }[]
}) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [busy, start] = useTransition()
  const [commission, setCommission] = useState('percent')
  const [discount, setDiscount] = useState('none')

  const add = (data: FormData) =>
    start(async () => {
      const result = await createAffiliate(data)
      if (!result.ok) return setError(result.error)
      setAdding(false)
      router.push(`/team/affiliates/${result.id}`)
    })

  return (
    <PageFrame
      title="Affiliates"
      actions={<div className="wb"><button type="button" className="btn-new" onClick={() => { setError(''); setCommission('percent'); setDiscount('none'); setAdding(true) }}>+ Add affiliate</button></div>}
    >
      <div className="wb wb-work wb-adm">
        <table>
          <thead><tr><th>Affiliate</th><th>Code</th><th>Commission</th><th>Referred</th></tr></thead>
          <tbody>
            {!rows.length && <tr className="empty"><td colSpan={4}>No affiliates yet.</td></tr>}
            {rows.map((a) => (
              <tr key={a.id} className="item" onClick={() => router.push(`/team/affiliates/${a.id}`)}>
                <td>
                  <Link href={`/team/affiliates/${a.id}`} className="ttl">{a.name}</Link>
                  {!a.active && <> <span className="pill l gray">Inactive</span></>}
                </td>
                <td className="mono">{a.code}</td>
                <td>{a.terms}</td>
                <td>{a.referred}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding && (
        <Drawer title="Add affiliate" submit="Add affiliate" busy={busy} error={error} onClose={() => setAdding(false)} onSubmit={add}>
          <Field label="Name"><input className="inp" name="name" required autoFocus autoComplete="off" /></Field>
          <Field label="Referral code"><input className="inp" name="code" required minLength={3} maxLength={32} pattern="[A-Za-z0-9_\-]+" title="Letters, numbers, dashes and underscores" autoComplete="off" autoCapitalize="characters" /></Field>
          <Field label="Contact email (optional)"><input className="inp" name="contact_email" type="email" autoComplete="off" /></Field>
          <Field label="Commission type">
            <select className="inp" name="commission_type" value={commission} onChange={(e) => setCommission(e.target.value)}>
              <option value="percent">% of fees</option>
              <option value="flat">$ per agency per month</option>
            </select>
          </Field>
          <Field label={commission === 'percent' ? 'Commission (%)' : 'Commission ($)'}>
            <input className="inp" name="commission_value" type="number" min={0} max={commission === 'percent' ? 100 : undefined} step="0.01" required />
          </Field>
          <Field label="Commission lasts">
            <select className="inp" name="commission_months" defaultValue="">
              <option value="">While they keep paying</option>
              {MONTHS.map((m) => <option key={m} value={m}>{m} {m === 1 ? 'month' : 'months'}</option>)}
            </select>
          </Field>
          <Field label="Intro discount type">
            <select className="inp" name="discount_type" value={discount} onChange={(e) => setDiscount(e.target.value)}>
              <option value="none">No discount</option>
              <option value="percent">% off</option>
              <option value="amount">$ off</option>
            </select>
          </Field>
          {discount !== 'none' && (
            <>
              <Field label={discount === 'percent' ? 'Discount (%) per account' : 'Discount ($) per account'}>
                <input className="inp" name="discount_value" type="number" min={0.01} max={discount === 'percent' ? 100 : undefined} step="0.01" required />
              </Field>
              <Field label="Discount lasts">
                <select className="inp" name="intro_discount_months" defaultValue="3">
                  {MONTHS.map((m) => <option key={m} value={m}>{m} {m === 1 ? 'month' : 'months'}</option>)}
                </select>
              </Field>
            </>
          )}
          <Field label="Notes (optional)"><input className="inp" name="notes" autoComplete="off" /></Field>
          <p style={{ color: '#6b7280', fontSize: 13 }}>Commission terms can’t be changed after the affiliate is added.</p>
        </Drawer>
      )}
    </PageFrame>
  )
}

export function AffiliateDetail({ affiliate, statement, agencies, history }: {
  affiliate: {
    id: string; name: string; code: string; contactEmail: string | null; notes: string | null
    active: boolean; terms: string; discount: string; link: string
  }
  statement: {
    period: string; label: string; currentMonth: string; paid: string | null; ended: boolean; incomplete: boolean
    lines: { agency: string; label: string; note: string | null; started: string; fees: string; commission: string }[]
    fees: string; commission: string; adjustments: { label: string; amount: string }[]; total: string
  }
  agencies: { id: string; name: string; referred: string; how: string; active: boolean }[]
  history: { period: string; label: string; paid: string; reference: string | null; total: string }[]
}) {
  const router = useRouter()
  const [form, setForm] = useState<'edit' | 'pay' | null>(null)
  const [error, setError] = useState('')
  const [busy, start] = useTransition()
  const [note, setNote] = useNote()
  const here = `/team/affiliates/${affiliate.id}`

  const submit = (job: typeof updateAffiliate, extra: Record<string, string>) => (data: FormData) => {
    Object.entries(extra).forEach(([k, v]) => data.set(k, v))
    setError('')
    start(async () => {
      const result = await job(data)
      if (!result.ok) return setError(result.error)
      setForm(null)
      setNote(result.message)
    })
  }
  const open = (f: 'edit' | 'pay') => { setError(''); setForm(f) }

  return (
    <PageFrame
      title={affiliate.name}
      crumbs={[{ label: 'Affiliates', href: '/team/affiliates' }, { label: affiliate.name }]}
      actions={<div className="wb"><button type="button" className="btn-line" onClick={() => open('edit')}>Edit details</button></div>}
    >
      <div className="wb wb-work wb-adm">
        <div className="kv"><span className="k">Commission</span><span>{affiliate.terms}</span></div>
        <div className="kv"><span className="k">Referral code</span><span className="mono">{affiliate.code}</span></div>
        <div className="kv"><span className="k">Intro discount</span><span>{affiliate.discount}</span></div>
        <div className="kv">
          <span className="k">Sign-up link</span>
          <span className="mono brk">{affiliate.link}</span>
          <button type="button" className="btn-line" onClick={() => navigator.clipboard.writeText(affiliate.link).then(() => setNote('Link copied'))}>Copy</button>
        </div>
        <div className="kv"><span className="k">Status</span><span>{affiliate.active ? 'Active' : 'Inactive'}</span></div>

        <div className="sh">
          <h2>{statement.label}</h2>
          <span className={`pill l ${statement.paid ? 'green' : 'gray'}`}>
            {statement.paid ?? (statement.ended ? 'Not yet paid' : 'Month in progress')}
          </span>
          <span className="sp" />
          <input
            type="month"
            aria-label="Month"
            className="month"
            value={statement.period}
            max={statement.currentMonth}
            onChange={(e) => e.target.value && router.replace(`${here}?period=${e.target.value}`, { scroll: false })}
          />
          <a className="btn-line" href={`${here}/statement?period=${statement.period}`}>Download CSV</a>
          {!statement.paid && statement.ended && !statement.incomplete && (
            <button type="button" className="btn-new" onClick={() => open('pay')}>Mark as paid</button>
          )}
        </div>
        {statement.incomplete && <p className="warn" role="alert">Stripe could not be read completely, so these numbers may be low. Reload to try again.</p>}
        <table className="st">
          <thead><tr><th>Agency</th><th>Referred account</th><th>Started</th><th className="r">Fees collected</th><th className="r">Commission</th></tr></thead>
          <tbody>
            {!statement.lines.length && !statement.adjustments.length && <tr className="empty"><td colSpan={5}>No fees collected this month.</td></tr>}
            {statement.lines.map((l, i) => (
              <tr key={i}>
                <td>{l.agency}</td>
                <td>{l.label}{l.note && <div className="why">{l.note}</div>}</td>
                <td>{l.started}</td>
                <td className="r">{l.fees}</td>
                <td className="r">{l.commission}</td>
              </tr>
            ))}
            {(statement.lines.length > 0 || statement.adjustments.length > 0) && (
              <>
                <tr className="sum"><td colSpan={3}>Total for {statement.label}</td><td className="r">{statement.fees}</td><td className="r">{statement.commission}</td></tr>
                {statement.adjustments.map((a) => (
                  <tr key={a.label}><td colSpan={4}>{a.label}</td><td className="r">{a.amount}</td></tr>
                ))}
                <tr className="sum"><td colSpan={4}>Total payout</td><td className="r">{statement.total}</td></tr>
              </>
            )}
          </tbody>
        </table>

        <div className="sh"><h2>Referred agencies</h2></div>
        <table>
          <thead><tr><th>Agency</th><th>Referred</th><th>How</th><th>Status</th></tr></thead>
          <tbody>
            {!agencies.length && <tr className="empty"><td colSpan={4}>No agencies referred yet.</td></tr>}
            {agencies.map((a) => (
              <tr key={a.id} className="item" onClick={() => router.push(`/team/agencies/${a.id}`)}>
                <td><Link href={`/team/agencies/${a.id}`} className="ttl">{a.name}</Link></td>
                <td>{a.referred}</td>
                <td>{a.how}</td>
                <td>{a.active ? 'Active' : 'No active accounts'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {history.length > 0 && (
          <>
            <div className="sh"><h2>Paid statements</h2></div>
            <table>
              <thead><tr><th>Month</th><th>Paid</th><th>Reference</th><th className="r">Total</th></tr></thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.period} className="item" onClick={() => router.replace(`${here}?period=${h.period}`)}>
                    <td><Link href={`${here}?period=${h.period}`} className="ttl">{h.label}</Link></td>
                    <td>{h.paid}</td>
                    <td>{h.reference ?? '—'}</td>
                    <td className="r">{h.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      {form === 'edit' && (
        <Drawer title="Edit details" submit="Save" busy={busy} error={error} onClose={() => setForm(null)} onSubmit={submit(updateAffiliate, { id: affiliate.id })}>
          <Field label="Name"><input className="inp" name="name" required defaultValue={affiliate.name} /></Field>
          <Field label="Contact email"><input className="inp" name="contact_email" type="email" defaultValue={affiliate.contactEmail ?? ''} /></Field>
          <Field label="Notes"><input className="inp" name="notes" defaultValue={affiliate.notes ?? ''} /></Field>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" name="active" defaultChecked={affiliate.active} /> Active (accepts new referrals and gives the intro discount)
          </label>
        </Drawer>
      )}
      {form === 'pay' && (
        <Drawer title={`Mark ${statement.label} as paid`} submit="Mark as paid" busy={busy} error={error} onClose={() => setForm(null)} onSubmit={submit(markStatementPaid, { affiliate_id: affiliate.id, period: statement.period })}>
          <p style={{ marginBottom: 20 }}>Total payout {statement.total}. This records that you sent it and freezes these numbers. It does not move money.</p>
          <Field label="Payment reference (optional)"><input className="inp" name="reference" autoComplete="off" autoFocus /></Field>
        </Drawer>
      )}
      {note}
    </PageFrame>
  )
}
