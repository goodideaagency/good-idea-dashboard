'use client'

// One service: its form, its checklist and (monthly services) its monthly audit. Each is a template
// that other services can share.

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useContext, useRef, useState, type ReactNode } from 'react'
import { chooseForm, clearList, saveList, type FormChoice } from '@/app/team/(workspace)/services/actions'
import type { FormTemplate, ListKind, ListTemplate, ServiceSetup } from '@/lib/services-data'
import { cadenceFor, type Cadence } from '@/lib/services'
import { FormBuilder, FormName } from './form-builder'
import { ItemList, toItems, type Item } from './item-list'
import { TemplatePicker } from './template-picker'
import { useLeaveWarning } from './use-leave-warning'
import './board.generated.css'
import './services.css'

export type Tab = 'form' | 'check' | 'audit'
type Draft = { templateId: string | null; none: boolean; name: string; items: Item[]; cadence: Cadence; days: string; dirty: boolean; saved: boolean }

const BACK = { label: 'Services', href: '/team/services' }
const REPEATS: [Cadence, string][] = [
  ['weekly', 'Weekly'],
  ['monthly', 'Monthly'],
  ['every_n_days', 'Every N days'],
]

function startDraft(service: ServiceSetup, lists: ListTemplate[], kind: ListKind): Draft {
  const use = kind === 'work' ? service.work : service.audit
  const t = lists.find((x) => x.id === use?.templateId)
  return {
    templateId: t?.id ?? null,
    none: !t,
    name: t?.name ?? '',
    items: toItems(t?.items ?? []),
    cadence: cadenceFor(service.monthly, kind, use?.cadence ?? null),
    days: String(use?.days ?? 14),
    dirty: false,
    saved: !!use,
  }
}

// The picker above a form's questions edits the same name the builder saves.
function FormPickerRow({ render }: { render: (name: string, setName: (v: string) => void) => ReactNode }) {
  const { name, setName } = useContext(FormName)
  return render(name, setName)
}

export function ServiceEditor({ service, forms, lists, initialTab }: { service: ServiceSetup; forms: FormTemplate[]; lists: ListTemplate[]; initialTab: Tab }) {
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab === 'audit' && !service.monthly ? 'form' : initialTab)
  const [drafts, setDrafts] = useState<Record<ListKind, Draft>>(() => ({ work: startDraft(service, lists, 'work'), audit: startDraft(service, lists, 'audit') }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const flush = useRef<(() => Promise<boolean>) | null>(null)

  const form = forms.find((f) => f.id === service.formId)
  const dirty = drafts.work.dirty || drafts.audit.dirty
  useLeaveWarning(dirty)

  const show = (t: Tab) => {
    setTab(t)
    setError('')
    window.history.replaceState(null, '', `/team/services/${service.slug}?tab=${t}`)
  }

  const heading = (
    <>
      <h1>{service.label}</h1>
      <div className="tabs">
        <div className="seg">
          {([['form', 'Form'], ['check', 'Checklist'], ['audit', 'Monthly audit']] as const)
            .filter(([t]) => t !== 'audit' || service.monthly)
            .map(([t, label]) => (
              <button key={t} type="button" className={`tab${tab === t ? ' on' : ''}`} aria-pressed={tab === t} onClick={() => show(t)}>
                {label}
              </button>
            ))}
        </div>
      </div>
    </>
  )

  // ---- form ------------------------------------------------------------------------------------
  const pickForm = async (choice: FormChoice) => {
    setBusy(true)
    setError('')
    // Anything typed in the form being left is saved first.
    if (!flush.current || (await flush.current())) {
      const res = await chooseForm(service.slug, choice).catch(() => null)
      if (res?.ok) router.refresh()
      else setError(res?.error ?? 'That did not save. Please try again.')
    }
    setBusy(false)
  }

  const picker = (name: string | null, setName: (v: string) => void) => (
    <TemplatePicker
      name={name}
      onName={setName}
      also={(form?.usedBy ?? []).filter((l) => l !== service.label)}
      options={forms.map((f) => ({ id: f.id, name: f.name, uses: f.usedBy.length }))}
      currentId={form?.id ?? null}
      busy={busy}
      onUse={(id) => void pickForm({ use: id })}
      onCopy={() => void pickForm('copy')}
      onNew={() => void pickForm('new')}
      onNone={() => void pickForm({ use: null })}
    />
  )

  // ---- checklist and audit ---------------------------------------------------------------------
  const patch = (kind: ListKind, p: Partial<Draft>) => {
    setSaved(false)
    setError('')
    setDrafts((d) => ({ ...d, [kind]: { ...d[kind], dirty: true, ...p } }))
  }

  const save = async () => {
    setBusy(true)
    setError('')
    if (flush.current) await flush.current()
    for (const kind of ['work', 'audit'] as const) {
      const d = drafts[kind]
      if (!d.dirty) continue
      const res = d.none
        ? await clearList(service.slug, kind).catch(() => null)
        : await saveList({
            slug: service.slug,
            kind,
            templateId: d.templateId,
            name: d.name,
            items: d.items.map((i) => i.text),
            cadence: d.cadence,
            days: Number(d.days),
          }).catch(() => null)
      if (!res?.ok) {
        setError(res?.error ?? 'That did not save. Please try again.')
        setBusy(false)
        return
      }
      setDrafts((all) => ({ ...all, [kind]: { ...all[kind], templateId: d.none ? null : (res.id ?? d.templateId), dirty: false, saved: !d.none } }))
    }
    setSaved(true)
    router.refresh()
    setBusy(false)
  }

  const listTab = (kind: ListKind) => {
    const d = drafts[kind]
    const options = lists.filter((t) => t.kind === kind)
    const current = options.find((t) => t.id === d.templateId)
    const also = (current?.usedBy ?? []).filter((l) => l !== service.label)
    return (
      <>
        <TemplatePicker
          name={d.none ? null : d.name}
          onName={(name) => patch(kind, { name })}
          also={also}
          options={options.map((t) => ({ id: t.id, name: t.name, uses: t.usedBy.length }))}
          currentId={d.none ? null : d.templateId}
          busy={busy}
          onUse={(id) => {
            const t = options.find((x) => x.id === id)
            if (t) patch(kind, { templateId: t.id, none: false, name: t.name, items: toItems(t.items) })
          }}
          onCopy={() => patch(kind, { templateId: null, none: false, name: `${d.name} copy` })}
          onNew={() => patch(kind, { templateId: null, none: false, name: 'Untitled', items: [] })}
          onNone={() => patch(kind, { templateId: null, none: true, name: '', items: [], dirty: d.saved })}
        />
        {!d.none && kind === 'work' && service.monthly && (
          <div className="rep">
            <span className="k">Repeats</span>
            <div className="seg">
              {REPEATS.map(([c, label]) => (
                <button key={c} type="button" className={`tab${d.cadence === c ? ' on' : ''}`} aria-pressed={d.cadence === c} onClick={() => patch(kind, { cadence: c })}>
                  {label}
                </button>
              ))}
            </div>
            {d.cadence === 'every_n_days' && <input type="number" min={1} max={365} aria-label="Number of days" value={d.days} onChange={(e) => patch(kind, { days: e.target.value })} />}
          </div>
        )}
        {/* A new list each time the template changes, so half-typed text does not follow it. */}
        {!d.none && <ItemList key={d.templateId ?? d.name} items={d.items} onChange={(items) => patch(kind, { items })} />}
      </>
    )
  }

  return (
    <>
      {form && (
        <div hidden={tab !== 'form'}>
          <FormBuilder
            key={form.id}
            initial={form}
            back={BACK}
            here={service.label}
            previewTitle={service.label}
            monthly={service.monthly}
            flushRef={flush}
            head={
              <>
                {heading}
                <FormPickerRow render={picker} />
                {error && (
                  <p role="alert" className="err">
                    {error}
                  </p>
                )}
              </>
            }
          />
        </div>
      )}
      {(tab !== 'form' || !form) && (
        <div>
          <div className="bar">
            <div className="crumb">
              <Link href={BACK.href}>{BACK.label}</Link>
              <span>/</span>
              <b>{service.label}</b>
            </div>
            <span className="sp" />
            {error && (
              <span role="alert" className="err">
                {error}
              </span>
            )}
            {saved && !dirty && <span className="state">Saved</span>}
            {tab !== 'form' && (
              <button type="button" className="btn-go" disabled={busy || !dirty} onClick={() => void save()}>
                Save
              </button>
            )}
          </div>
          <div className="doc svc">
            {heading}
            {tab === 'form' ? picker(null, () => {}) : listTab(tab === 'audit' ? 'audit' : 'work')}
          </div>
        </div>
      )}
    </>
  )
}
