'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Fragment, useState } from 'react'
import './board.generated.css'

export type FormRow = {
  id: string
  name: string
  used: string
  group: 'Monthly services' | 'One-time services' | 'Not used yet'
  questions: number
  edited: string
  draft: boolean
}

const GROUPS = ['Monthly services', 'One-time services', 'Not used yet'] as const

export function FormList({ rows }: { rows: FormRow[] }) {
  const router = useRouter()
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const groups = GROUPS.map((g) => ({ g, rows: rows.filter((r) => r.group === g) })).filter((x) => x.rows.length)

  return (
    <div className="page">
      <div className="head">
        <h1>Forms</h1>
        <Link href="/team/forms/new" className="btn-yellow btn-add">
          + New form
        </Link>
      </div>
      <table>
        <colgroup>
          <col style={{ width: '32%' }} />
          <col style={{ width: '42%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '14%' }} />
        </colgroup>
        <tbody>
          {groups.map(({ g, rows }, i) => (
            <Fragment key={g}>
              {i > 0 && (
                <tr className="gap">
                  <td colSpan={4} />
                </tr>
              )}
              <tr className={`grow t-gray${closed[g] ? ' closed' : ''}`} onClick={() => setClosed((c) => ({ ...c, [g]: !c[g] }))}>
                <td colSpan={4}>
                  <div className="band">
                    <span className="caret">
                      <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor">
                        <path d="M5 8h14l-7 8z" />
                      </svg>
                    </span>
                    <span className="gname">{g}</span>
                    <span className="gcnt">{rows.length}</span>
                  </div>
                </td>
              </tr>
              {!closed[g] && (
                <>
                  <tr className="colh">
                    <th>Form</th>
                    <th>Used for</th>
                    <th>Questions</th>
                    <th className="r">Edited</th>
                  </tr>
                  {rows.map((r) => (
                    <tr key={r.id} className="item" onClick={() => router.push(`/team/forms/${r.id}`)}>
                      <td>
                        <Link href={`/team/forms/${r.id}`} className="ttl" onClick={(e) => e.stopPropagation()}>
                          {r.name || 'Untitled form'}
                        </Link>
                        {r.draft && (
                          <span className="pill l gray" style={{ marginLeft: 8 }}>
                            Draft
                          </span>
                        )}
                      </td>
                      <td>{r.used || <span className="dash">—</span>}</td>
                      <td>{r.questions}</td>
                      <td className="r">{r.edited}</td>
                    </tr>
                  ))}
                </>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
