'use client'

import { PageFrame } from '@/components/page-frame'
import { Fragment, useEffect, useState, useTransition } from 'react'
import {
  accessSummary, lastSignInLabel, MEMBER_ROLES, otherManager, splitAccess, takeovers, toggleAccess, validateInvite,
  type Member, type MemberRole, type TreeAgency,
} from '@/lib/team-members'
import { deactivatePerson, invitePerson, reactivatePerson, savePerson, sendSignInLink, type TeamResult } from '@/app/team/(workspace)/members/actions'
import { Avatar } from '../team-ui'
import './board.css'
import './board.generated.css'

// The Team page, built to its approved mockup. Class names are the mockup's own.

const CARET = <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden><path d="M5 8h14l-7 8z" /></svg>
const mark = (d: string) => (
  <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
)
const TICK = mark('M5 12.5l4.5 4.5L19 7.5')
const DASH = mark('M6 12h12')
const CLOSE = <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
const CHEV = <svg className="chev" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>

type Draft = {
  id: string; name: string; email: string; role: MemberRole; active: boolean
  granted: string[]; assigned: string[]; isNew: boolean; me: boolean; invited: boolean
}
type Ask = { title: string; text: string; go: string; red?: boolean; then: () => void }
type Tick = 'on' | 'some' | 'inh' | ''

// Open the branches that already hold something, so it is visible straight away.
function openBranches(tree: TreeAgency[], d: Draft) {
  const open: Record<string, boolean> = {}
  for (const a of tree) {
    for (const c of a.clients) {
      const inside = c.projects.some((p) => d.granted.includes(p.id) || d.assigned.includes(p.id))
      if (inside || d.granted.includes(c.id)) open[a.id] = true
      if (inside) open[c.id] = true
    }
  }
  return open
}

export function TeamBoard({ members, tree, today }: { members: Member[]; tree: TreeAgency[]; today: string }) {
  const [tab, setTab] = useState<'active' | 'off'>('active')
  const [shut, setShut] = useState<Record<string, boolean>>({})
  const [draft, setDraft] = useState<Draft | null>(null)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [ask, setAsk] = useState<Ask | null>(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [handOver, setHandOver] = useState<{ link: string; email: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, start] = useTransition()

  const active = members.filter((m) => m.active)
  const off = members.filter((m) => !m.active)
  const list = tab === 'active' ? active : off

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (ask) setAsk(null)
      else if (handOver) setHandOver(null)
      else setDraft(null)
    }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [ask, handOver])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(''), 2200)
    return () => window.clearTimeout(t)
  }, [toast])

  function openDrawer(m: Member | null) {
    const d: Draft = m
      ? { id: m.id, name: m.name, email: m.email, role: m.role, active: m.active, granted: m.granted, assigned: m.assigned, isNew: false, me: m.me, invited: !m.lastSignIn }
      : { id: '', name: '', email: '', role: 'ads_manager', active: true, granted: [], assigned: [], isNew: true, me: false, invited: false }
    setDraft(d)
    setOpen(openBranches(tree, d))
    setError('')
  }

  function run(action: () => Promise<TeamResult>) {
    setError('')
    start(async () => {
      let result: TeamResult
      try {
        result = await action()
      } catch {
        result = { ok: false, error: 'That did not work. Please try again.' }
      }
      if (!result.ok) return setError(result.error)
      setDraft(null)
      setTab('active')
      if (result.link && result.email) {
        setCopied(false)
        setHandOver({ link: result.link, email: result.email })
      } else setToast(result.message)
    })
  }

  function save() {
    if (!draft) return
    const d = draft
    const access = splitAccess(tree, d.granted)
    if (d.isNew) {
      const bad = validateInvite(d.name, d.email, members.map((m) => m.email))
      if (bad) return setError(bad)
    }
    const go = () =>
      run(() =>
        d.isNew ? invitePerson({ name: d.name, email: d.email, role: d.role, access })
          : d.active ? savePerson({ id: d.id, role: d.role, access })
          : reactivatePerson({ id: d.id, role: d.role, access })
      )
    const taken = takeovers(tree, members, d.id, d.role, d.granted)
    if (taken.length) setAsk({ title: 'Change account manager?', text: taken.join(' '), go: 'Change', then: go })
    else go()
  }

  function askOff() {
    if (!draft) return
    const d = draft
    setAsk({
      title: d.invited ? 'Cancel invite?' : `Deactivate ${d.name}?`,
      text: d.invited ? `The link sent to ${d.email} will stop working.` : 'They can no longer sign in. Their comments and history stay.',
      go: d.invited ? 'Cancel invite' : 'Deactivate',
      red: true,
      then: () => run(() => deactivatePerson(d.id)),
    })
  }

  function node(level: 'a' | 'c' | 'pj', id: string, label: string, state: Tick, o: { locked?: boolean; twist?: boolean; side?: string }) {
    const flip = () => !o.locked && setDraft((d) => d && { ...d, granted: toggleAccess(tree, d.granted, id) })
    return (
      <div
        key={id}
        className={`nd ${level}${o.locked ? ' locked' : ''}`}
        role="checkbox"
        aria-checked={state === 'some' ? 'mixed' : state !== ''}
        aria-disabled={o.locked || undefined}
        aria-label={label}
        tabIndex={o.locked ? -1 : 0}
        onClick={flip}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== ' ' && e.key !== 'Enter')) return
          e.preventDefault()
          flip()
        }}
      >
        {level === 'pj' ? null : o.twist === undefined ? <span className="tw" /> : (
          <button type="button" className={`tw${o.twist ? '' : ' shut'}`} aria-label="Show what is inside"
            onClick={(e) => { e.stopPropagation(); setOpen((x) => ({ ...x, [id]: !x[id] })) }}>
            {CHEV}
          </button>
        )}
        <span className={`bx${state ? ` ${state}` : ''}`}>{state === 'some' ? DASH : state ? TICK : null}</span>
        <span className="lbl">{label}</span>
        {o.side && <span className="side2">{o.side}</span>}
      </div>
    )
  }

  function accessTree(d: Draft) {
    const has = (id: string) => d.granted.includes(id)
    const asg = (id: string) => d.assigned.includes(id)
    return tree.map((a) => {
      const inside = a.clients.some((c) => has(c.id) || c.projects.some((p) => has(p.id) || asg(p.id)))
      const other = d.role === 'account_manager' ? otherManager(members, a.id, d.id) : null
      return (
        <Fragment key={a.id}>
          {node('a', a.id, a.name, has(a.id) ? 'on' : inside ? 'some' : '', { twist: !!open[a.id], side: other?.name })}
          {open[a.id] && a.clients.map((c) => {
            const viaA = has(a.id)
            const some = c.projects.some((p) => has(p.id) || asg(p.id))
            return (
              <Fragment key={c.id}>
                {node('c', c.id, c.name, viaA ? 'inh' : has(c.id) ? 'on' : some ? 'some' : '', { twist: c.projects.length ? !!open[c.id] : undefined, locked: viaA })}
                {open[c.id] && c.projects.map((p) => {
                  const via = viaA || has(c.id)
                  return node('pj', p.id, p.name, via || asg(p.id) ? 'inh' : has(p.id) ? 'on' : '', { locked: via || asg(p.id), side: asg(p.id) ? 'Assigned' : undefined })
                })}
              </Fragment>
            )
          })}
        </Fragment>
      )
    })
  }

  const shown = MEMBER_ROLES.map((r) => ({ ...r, rows: list.filter((m) => m.role === r.key) })).filter((r) => r.rows.length)

  return (
    <PageFrame
      title="Team"
      actions={
        <div className="wb wb-tm">
          <button type="button" className="btn-yellow btn-add" onClick={() => openDrawer(null)}>+ Add person</button>
        </div>
      }
    >
    <div className="wb wb-work wb-tm">
      <div className="tabs">
        <div className="seg">
          <button type="button" className={`tab${tab === 'active' ? ' on' : ''}`} onClick={() => setTab('active')}>Active<span className="c">{active.length}</span></button>
          <button type="button" className={`tab${tab === 'off' ? ' on' : ''}`} onClick={() => setTab('off')}>Deactivated<span className="c">{off.length}</span></button>
        </div>
      </div>
      <table>
        <colgroup><col style={{ width: '34%' }} /><col style={{ width: '36%' }} /><col style={{ width: '14%' }} /><col style={{ width: '16%' }} /></colgroup>
        <tbody>
          {!shown.length && <tr className="empty"><td colSpan={4}>Nobody here.</td></tr>}
          {shown.map((r, i) => (
            <Fragment key={r.key}>
              {i > 0 && <tr className="gap"><td colSpan={4} /></tr>}
              <tr className={`grow t-gray${shut[r.key] ? ' closed' : ''}`} onClick={() => setShut((s) => ({ ...s, [r.key]: !s[r.key] }))}>
                <td colSpan={4}><div className="band"><span className="caret">{CARET}</span><span className="gname">{r.label}</span><span className="gcnt">{r.rows.length}</span></div></td>
              </tr>
              {!shut[r.key] && (
                <>
                  <tr className="colh"><th>Name</th><th>Access</th><th>Open projects</th><th className="r">Last sign in</th></tr>
                  {r.rows.map((m) => (
                    <tr key={m.id} className="item p" tabIndex={0} onClick={() => openDrawer(m)}
                      onKeyDown={(e) => { if (e.key === 'Enter') openDrawer(m) }}>
                      <td><div className="who"><Avatar name={m.name} size={36} /><span className="t"><span className="nm">{m.name}</span><span className="em">{m.email}</span></span></div></td>
                      <td className="clip">{accessSummary(tree, m) ?? <span className="muted">No access</span>}</td>
                      <td>{m.openProjects || <span className="dash">—</span>}</td>
                      <td className="r">{m.lastSignIn ? lastSignInLabel(m.lastSignIn, today) : <span className="muted">Invite sent</span>}</td>
                    </tr>
                  ))}
                </>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>

      {draft && (
        <>
          <div className="veil show" onClick={() => setDraft(null)} />
          <div className="drawer show" role="dialog" aria-modal="true" aria-label={draft.isNew ? 'Add person' : draft.name}>
            <div className="dhead">
              {draft.isNew ? <h2>Add person</h2> : (
                <>
                  <Avatar name={draft.name} size={36} />
                  <div><h2>{draft.name}</h2><div className="em">{draft.email}</div></div>
                </>
              )}
              <button type="button" className="x" aria-label="Close" onClick={() => setDraft(null)}>{CLOSE}</button>
            </div>
            <div className="dbody">
              {draft.isNew && (
                <>
                  <label className="fl"><span className="lb">Name</span>
                    <input className="inp" value={draft.name} autoComplete="off" autoFocus onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="fl"><span className="lb">Email</span>
                    <input className="inp" type="email" value={draft.email} autoComplete="off" onChange={(e) => setDraft({ ...draft, email: e.target.value })} />
                  </label>
                </>
              )}
              {error && <div className="err" style={{ margin: '-8px 0 20px' }} role="alert">{error}</div>}
              <div className="fl">
                <span className="lb">Role</span>
                <div className="seg">
                  {MEMBER_ROLES.map((r) => (
                    <button type="button" key={r.key} className={`tab${draft.role === r.key ? ' on' : ''}`}
                      disabled={(draft.me || !draft.active) && draft.role !== r.key}
                      onClick={() => setDraft({ ...draft, role: r.key })}>
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="fl">
                <span className="lb">Access</span>
                {draft.role === 'admin' ? <div className="everything">Everything</div> : <div className="tree">{accessTree(draft)}</div>}
              </div>
            </div>
            <div className="dfoot">
              {!draft.isNew && draft.active && !draft.me && (
                <>
                  <button type="button" className="lnkb red" disabled={busy} onClick={askOff}>{draft.invited ? 'Cancel invite' : 'Deactivate'}</button>
                  <button type="button" className="lnkb" disabled={busy} onClick={() => run(() => sendSignInLink(draft.id))}>{draft.invited ? 'Resend invite' : 'Send sign-in link'}</button>
                </>
              )}
              <span className="sp" />
              <button type="button" className="btn-s" onClick={() => setDraft(null)}>Cancel</button>
              <button type="button" className="btn-go" disabled={busy} onClick={save}>
                {draft.isNew ? 'Send invite' : draft.active ? 'Save' : 'Reactivate'}
              </button>
            </div>
          </div>
        </>
      )}

      {ask && (
        <>
          <div className="veil top show" onClick={() => setAsk(null)} />
          <div className="modal show" role="alertdialog" aria-modal="true" aria-label={ask.title}>
            <h3>{ask.title}</h3>
            <p>{ask.text}</p>
            <div className="acts">
              <button type="button" className="btn-s" onClick={() => setAsk(null)}>Cancel</button>
              <button type="button" className={`btn-go${ask.red ? ' red' : ''}`} onClick={() => { setAsk(null); ask.then() }}>{ask.go}</button>
            </div>
          </div>
        </>
      )}

      {/* Only when the email could not be sent: the link has to reach them some other way. */}
      {handOver && (
        <>
          <div className="veil top show" />
          <div className="modal show" role="dialog" aria-modal="true" aria-label="Email not sent">
            <h3>Email not sent</h3>
            <p>Copy this link and send it to {handOver.email}. It works once.</p>
            <input className="inp" readOnly value={handOver.link} onFocus={(e) => e.target.select()} style={{ marginBottom: 20 }} />
            <div className="acts">
              <button type="button" className="btn-s" onClick={() => setHandOver(null)}>Done</button>
              <button type="button" className="btn-go" onClick={() => navigator.clipboard.writeText(handOver.link).then(() => setCopied(true))}>
                {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
          </div>
        </>
      )}

      <div className={`toast${toast ? ' show' : ''}`} role="status">{toast}</div>
    </div>
    </PageFrame>
  )
}
