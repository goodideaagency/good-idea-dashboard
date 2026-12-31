'use client'

// A checklist or audit template on its own page.

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { deleteTemplate, saveList } from '@/app/team/(workspace)/services/actions'
import type { ListKind, ListTemplate } from '@/lib/services-data'
import { Editable } from './editable'
import { ItemList, toItems } from './item-list'
import { useLeaveWarning } from './use-leave-warning'
import './board.generated.css'
import './services.css'

const LIST = '/team/services?view=templates'

export function TemplateEditor({ kind, template }: { kind: ListKind; template: ListTemplate | null }) {
  const router = useRouter()
  const [id, setId] = useState(template?.id ?? null)
  const [name, setName] = useState(template?.name ?? '')
  const [items, setItems] = useState(() => toItems(template?.items ?? []))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const usedBy = template?.usedBy ?? []
  useLeaveWarning(dirty)

  const changed = () => {
    setDirty(true)
    setSaved(false)
    setError('')
  }

  const save = async () => {
    setBusy(true)
    const res = await saveList({ slug: null, kind, templateId: id, name, items: items.map((i) => i.text), cadence: null, days: null }).catch(() => null)
    if (res?.ok) {
      setDirty(false)
      setSaved(true)
      if (!id && res.id) {
        setId(res.id)
        window.history.replaceState(null, '', `/team/services/templates/${kind === 'work' ? 'check' : 'audit'}/${res.id}`)
      }
    } else setError(res?.error ?? 'That did not save. Please try again.')
    setBusy(false)
  }

  const remove = async () => {
    if (id) {
      if (!window.confirm(`Delete "${name || 'Untitled'}"?`)) return
      const res = await deleteTemplate(kind, id).catch(() => null)
      if (!res?.ok) return setError(res?.error ?? 'That did not delete. Please try again.')
    }
    setDirty(false)
    router.push(LIST)
  }

  return (
    <>
      <div className="bar">
        <div className="crumb">
          <Link href={LIST}>Templates</Link>
          <span>/</span>
          <b>{name || 'Untitled'}</b>
        </div>
        <span className="sp" />
        {error && (
          <span role="alert" className="err">
            {error}
          </span>
        )}
        {saved && <span className="state">Saved</span>}
        {!usedBy.length && (
          <button type="button" className="btn-s" onClick={() => void remove()}>
            Delete
          </button>
        )}
        <button type="button" className="btn-go" disabled={busy || !dirty} onClick={() => void save()}>
          Save
        </button>
      </div>
      <div className="doc svc">
        <h1 className="ed">
          <Editable
            value={name}
            data-ph="Name"
            aria-label="Template name"
            style={{ display: 'block' }}
            onText={(v) => {
              setName(v)
              changed()
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
          />
        </h1>
        <div className="used">
          <span className="k">Used by</span>
          {usedBy.length ? (
            usedBy.map((label) => (
              <span key={label} className="tagx">
                {label}
              </span>
            ))
          ) : (
            <span className="tname none">None</span>
          )}
        </div>
        <ItemList
          items={items}
          onChange={(next) => {
            setItems(next)
            changed()
          }}
        />
      </div>
    </>
  )
}
