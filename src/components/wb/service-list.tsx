'use client'

// Admin -> Services: every service with its form, checklist and monthly audit, and every template.

import { useRouter } from 'next/navigation'
import { Fragment, useState, type ReactNode } from 'react'
import { deleteTemplate } from '@/app/team/(workspace)/services/actions'
import { PageFrame } from '@/components/page-frame'
import './board.generated.css'
import './services.css'

export type ServiceListRow = {
  slug: string
  label: string
  monthly: boolean
  tag: 'Draft' | 'Unpublished' | null
  form: string | null
  work: string | null
  audit: string | null
}
export type TemplateListRow = {
  kind: 'form' | 'work' | 'audit'
  id: string
  name: string
  usedBy: string
  size: string | null
  tag: 'Draft' | 'Unpublished' | null
  deletable: boolean
}
type View = 'services' | 'templates'

const DASH = <span className="dash">—</span>
const Tag = ({ tag }: { tag: string | null }) =>
  tag ? (
    <span className="pill l gray" style={{ marginLeft: 8 }}>
      {tag}
    </span>
  ) : null

function Group({ title, count, columns, closed, onToggle, first, children }: { title: string; count: number; columns: ReactNode[]; closed: boolean; onToggle: () => void; first: boolean; children: ReactNode }) {
  return (
    <>
      {!first && (
        <tr className="gap">
          <td colSpan={4} />
        </tr>
      )}
      <tr className={`grow t-gray${closed ? ' closed' : ''}`} onClick={onToggle}>
        <td colSpan={4}>
          <div className="band">
            <span className="caret">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
                <path d="M5 8h14l-7 8z" />
              </svg>
            </span>
            <span className="gname">{title}</span>
            <span className="gcnt">{count}</span>
          </div>
        </td>
      </tr>
      {!closed && (
        <>
          <tr className="colh">
            {columns.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
          {children}
        </>
      )}
    </>
  )
}

export function ServiceList({ initialView, services, templates }: { initialView: View; services: ServiceListRow[]; templates: TemplateListRow[] }) {
  const router = useRouter()
  const [view, setView] = useState<View>(initialView)
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const [adding, setAdding] = useState<{ top: number; left: number } | null>(null)
  const [error, setError] = useState('')

  const show = (v: View) => {
    setView(v)
    setError('')
    window.history.replaceState(null, '', v === 'templates' ? '/team/services?view=templates' : '/team/services')
  }
  const toggle = (g: string) => () => setClosed((c) => ({ ...c, [g]: !c[g] }))

  const remove = async (t: TemplateListRow) => {
    if (!window.confirm(`Delete "${t.name || 'Untitled'}"?`)) return
    const res = await deleteTemplate(t.kind, t.id).catch(() => null)
    if (res?.ok) router.refresh()
    else setError(res?.error ?? 'That did not delete. Please try again.')
  }

  return (
    <PageFrame title="Services">
    <div className="wb wb-work wb-fm">
      <div className="lhead">
        <div className="seg">
          {(['services', 'templates'] as const).map((v) => (
            <button key={v} type="button" className={`tab${view === v ? ' on' : ''}`} aria-pressed={view === v} onClick={() => show(v)}>
              {v === 'services' ? 'Services' : 'Templates'}
            </button>
          ))}
        </div>
        <span className="sp" />
        {error && (
          <span role="alert" className="err">
            {error}
          </span>
        )}
        {view === 'templates' && (
          <button
            type="button"
            className="btn-yellow btn-add"
            aria-expanded={adding !== null}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setAdding(adding ? null : { top: r.bottom + 6, left: r.right - 200 })
            }}
          >
            + New template
          </button>
        )}
      </div>

      {view === 'services' ? (
        <table>
          <colgroup>
            <col style={{ width: '38%' }} />
            <col style={{ width: '22%' }} />
            <col style={{ width: '22%' }} />
            <col style={{ width: '18%' }} />
          </colgroup>
          <tbody>
            {([['Monthly services', true], ['One-time services', false]] as const).map(([title, monthly], i) => {
              const rows = services.filter((s) => s.monthly === monthly)
              return (
                <Group key={title} title={title} count={rows.length} first={i === 0} closed={!!closed[title]} onToggle={toggle(title)} columns={['Service', 'Form', 'Checklist', monthly ? 'Monthly audit' : '']}>
                  {rows.map((s) => (
                    <tr key={s.slug} className="item" onClick={() => router.push(`/team/services/${s.slug}`)}>
                      <td>
                        <a href={`/team/services/${s.slug}`} className="ttl" onClick={(e) => e.preventDefault()}>
                          {s.label}
                        </a>
                        <Tag tag={s.tag} />
                      </td>
                      <td>{s.form ?? DASH}</td>
                      <td>{s.work ?? DASH}</td>
                      <td>{monthly ? (s.audit ?? DASH) : ''}</td>
                    </tr>
                  ))}
                </Group>
              )
            })}
          </tbody>
        </table>
      ) : (
        <table>
          <colgroup>
            <col style={{ width: '34%' }} />
            <col style={{ width: '46%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '6%' }} />
          </colgroup>
          <tbody>
            {([['Forms', 'form'], ['Checklists', 'work'], ['Monthly audits', 'audit']] as const).map(([title, kind], i) => {
              const rows = templates.filter((t) => t.kind === kind)
              return (
                <Group key={title} title={title} count={rows.length} first={i === 0} closed={!!closed[title]} onToggle={toggle(title)} columns={['Template', 'Used by', kind === 'form' ? 'Questions' : 'Items', '']}>
                  {rows.map((t) => {
                    const href = `/team/services/templates/${t.kind === 'work' ? 'check' : t.kind}/${t.id}`
                    return (
                      <tr key={t.id} className="item" onClick={() => router.push(href)}>
                        <td>
                          <a href={href} className="ttl" onClick={(e) => e.preventDefault()}>
                            {t.name || 'Untitled'}
                          </a>
                          <Tag tag={t.tag} />
                        </td>
                        <td className="clip">{t.usedBy || DASH}</td>
                        <td>{t.size ?? DASH}</td>
                        <td className="r">
                          {t.deletable && (
                            <button
                              type="button"
                              className="trash"
                              title="Delete template"
                              aria-label={`Delete ${t.name}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                void remove(t)
                              }}
                            >
                              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                              </svg>
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </Group>
              )
            })}
          </tbody>
        </table>
      )}

      {adding && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setAdding(null)} />
          <div role="menu" className="slash show newmenu" style={{ position: 'fixed', ...adding }}>
            {([['form', 'Form'], ['check', 'Checklist'], ['audit', 'Monthly audit']] as const).map(([kind, label]) => (
              <button key={kind} type="button" role="menuitem" className="o" onClick={() => router.push(`/team/services/templates/${kind}/new`)}>
                {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
    </PageFrame>
  )
}
