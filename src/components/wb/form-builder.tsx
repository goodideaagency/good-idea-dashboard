'use client'

// The form builder: one document, the way Tally edits. "/" or + adds a block, Enter moves on, the
// handle drags a block or changes its type. Built to the approved form-builder mockup.

import Link from 'next/link'
import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent } from 'react'
import { FormRenderer } from '@/components/form-renderer'
import { cleanBlocks, forPublishing, isChoice, isQuestion, publishProblem, type Block, type BlockType } from '@/lib/forms'
import type { FormState, FormSummary } from '@/lib/forms-data'
import type { ServiceRef } from '@/lib/forms-builtin'
import { publishForm, saveForm } from '@/app/team/(workspace)/forms/actions'
import './board.generated.css'

// 'line' is the empty row you type into. It exists only while editing.
type Draft = Omit<Block, 't'> & { t: BlockType | 'line' }
type Doc = { name: string; services: string[]; blocks: Draft[] }
type Menu = { id: string; mode: 'add' | 'turn'; filter: string; sel: number }

const PATHS: Record<string, string> = {
  plus: 'M12 5v14M5 12h14',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  short: 'M4 12h10',
  long: 'M4 7h16M4 12h16M4 17h10',
  one: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 9a3 3 0 100 6 3 3 0 000-6z',
  many: 'M4 4h16v16H4zM8 12l3 3 5-6',
  drop: 'M4 5h16v14H4zM8 10l4 4 4-4',
  check: 'M5 12l4 4 10-10',
  num: 'M10 4L8 20M16 4l-2 16M5 9h15M4 15h15',
  email: 'M3 6h18v12H3zM3 7l9 7 9-7',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  date: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  file: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  head: 'M6 4v16M18 4v16M6 12h12',
  text: 'M4 6h16M12 6v14',
  page: 'M4 12h3M10 12h4M17 12h3',
}

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={d === 'grip' ? 3.5 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[d]} />
    </svg>
  )
}

const QUESTIONS: [BlockType, string][] = [
  ['short', 'Short answer'],
  ['long', 'Long answer'],
  ['one', 'Pick one'],
  ['many', 'Pick several'],
  ['drop', 'Dropdown'],
  ['check', 'Checkbox'],
  ['num', 'Number'],
  ['email', 'Email'],
  ['link', 'Link'],
  ['date', 'Date'],
  ['file', 'File upload'],
]
const LAYOUT: [BlockType, string][] = [
  ['head', 'Heading'],
  ['text', 'Text'],
  ['page', 'New page'],
]

const uid = () => crypto.randomUUID()
const line = (): Draft => ({ id: uid(), t: 'line', q: '', req: false })
const option = (name = '') => ({ id: uid(), name })
const fresh = (t: BlockType): Draft => ({
  id: uid(),
  t,
  q: '',
  req: isQuestion(t) && t !== 'check' && t !== 'file' && t !== 'many',
  ...(isChoice(t) ? { o: [option()] } : {}),
})

// Text you edit in place. The DOM owns the caret; React only writes when the value differs.
function Editable({ value, onText, ...rest }: { value: string; onText: (v: string) => void } & HTMLAttributes<HTMLSpanElement>) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (el && el.textContent !== value) el.textContent = value
  }, [value])
  return (
    <span
      ref={ref}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(e) => onText((e.currentTarget.textContent ?? '').replace(/\n/g, ' '))}
      {...rest}
    />
  )
}

export function FormBuilder({ initial, services }: { initial: FormSummary; services: ServiceRef[] }) {
  const [doc, setDoc] = useState<Doc>(() => ({
    name: initial.name,
    services: initial.services,
    blocks: initial.blocks.length ? initial.blocks : [{ id: 'start', t: 'line', q: '', req: false }],
  }))
  const [state, setState] = useState<FormState>(initial.state)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [picking, setPicking] = useState<{ top: number; left: number } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)

  const focus = useRef<string | null>(initial.id === 'new' ? 'title' : null)
  const root = useRef<HTMLDivElement>(null)

  // ---- saving: edits are kept as a draft a moment after typing stops --------------------------
  const savedId = useRef<string | null>(initial.id === 'new' || initial.id.startsWith('builtin-') ? null : initial.id)
  const latest = useRef(doc)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chain = useRef<Promise<boolean>>(Promise.resolve(true))

  // One save at a time, so a new form is only created once.
  const save = () => {
    if (timer.current) clearTimeout(timer.current)
    chain.current = chain.current.then(async () => {
      if (!dirty.current) return true
      dirty.current = false
      const d = latest.current
      const blocks = cleanBlocks(d.blocks.filter((b) => b.t !== 'line'))
      const res = blocks
        ? await saveForm({ id: savedId.current, fromBuiltin: initial.id.startsWith('builtin-'), name: d.name, blocks, services: d.services }).catch(() => null)
        : null
      if (!res?.ok) {
        dirty.current = true
        setError(res?.error ?? 'That did not save. Please try again.')
        return false
      }
      if (!savedId.current) {
        savedId.current = res.id
        window.history.replaceState(null, '', `/team/forms/${res.id}`)
      }
      setError('')
      return true
    })
    return chain.current
  }
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      if (dirty.current) void saveRef.current()
    }
  }, [])

  const change = (make: (d: Doc) => Doc) => {
    const next = make(latest.current)
    latest.current = next
    dirty.current = true
    setDoc(next)
    setState((s) => (s === 'live' ? 'changed' : s))
    setError('')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void saveRef.current(), 700)
  }
  const blocksTo = (make: (b: Draft[]) => Draft[]) => change((d) => ({ ...d, blocks: make(d.blocks) }))
  const patch = (id: string, p: Partial<Draft>) => blocksTo((bs) => bs.map((b) => (b.id === id ? { ...b, ...p } : b)))

  const publish = async () => {
    const d = latest.current
    const problem = publishProblem(d.name, cleanBlocks(d.blocks.filter((b) => b.t !== 'line')) ?? [])
    if (problem) return setError(problem)
    setBusy(true)
    // A built-in form that has not been edited is saved first, then published.
    if (!savedId.current) dirty.current = true
    if (await save()) {
      const res = await publishForm(savedId.current as string).catch(() => null)
      if (res?.ok) {
        setState('live')
        setDoc((x) => {
          const blocks = forPublishing(x.blocks.filter((b) => b.t !== 'line') as Block[])
          latest.current = { ...x, blocks }
          return latest.current
        })
      } else setError(res?.error ?? 'That did not publish. Please try again.')
    }
    setBusy(false)
  }

  // ---- focus ----------------------------------------------------------------------------------
  useEffect(() => {
    const key = focus.current
    if (!key) return
    focus.current = null
    const el = root.current?.querySelector<HTMLElement>(`[data-f="${key}"]`)
    if (!el) return
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  })

  // Runs after the focus effect above, so a page that moved to show the new line is already settled.
  const menuBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = menuBox.current
    if (!menu || !box) return
    const anchor = root.current?.querySelector(menu.mode === 'turn' ? `[data-block="${menu.id}"] .grip` : `[data-f="${menu.id}"]`)
    if (!anchor) return
    const r = anchor.getBoundingClientRect()
    const above = r.top - box.offsetHeight - 6
    box.style.top = `${r.bottom + 6 + box.offsetHeight > window.innerHeight && above > 70 ? above : r.bottom + 6}px`
    box.style.left = `${r.left}px`
  })

  const addLine = (at: number) => {
    const l = line()
    focus.current = l.id
    blocksTo((bs) => [...bs.slice(0, at), l, ...bs.slice(at)])
    return l
  }
  const indexOf = (id: string) => latest.current.blocks.findIndex((b) => b.id === id)

  // ---- the block menu -------------------------------------------------------------------------
  const placeFor = (el: Element) => {
    const r = el.getBoundingClientRect()
    const below = r.bottom + 6
    return { top: below + 340 > window.innerHeight && r.top - 346 > 60 ? r.top - 346 : below, left: r.left }
  }
  const items = (m: Menu): [string, [BlockType, string][]][] => {
    const match = (list: [BlockType, string][]) => list.filter(([, name]) => name.toLowerCase().includes(m.filter.toLowerCase()))
    if (m.mode === 'turn') {
      const b = doc.blocks.find((x) => x.id === m.id)
      const list = b && (b.t === 'head' || b.t === 'text') ? [...QUESTIONS, ...LAYOUT.slice(0, 2)] : QUESTIONS
      return [['Turn into', match(list)]]
    }
    return [
      ['Questions', match(QUESTIONS)],
      ['Layout', match(LAYOUT)],
    ]
  }
  const choose = (m: Menu, t: BlockType) => {
    setMenu(null)
    if (m.mode === 'turn') {
      const b = latest.current.blocks.find((x) => x.id === m.id)
      if (!b) return
      focus.current = b.id
      patch(b.id, { t, req: isQuestion(t) && b.req, o: isChoice(t) ? (b.o?.length ? b.o : [option('Option 1'), option('Option 2')]) : undefined })
      return
    }
    const nb = fresh(t)
    focus.current = nb.id
    blocksTo((bs) => bs.flatMap((b) => (b.id !== m.id ? [b] : b.t === 'line' ? [nb] : [b, nb])))
  }

  useEffect(() => {
    if (!menu && !picking) return
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.slash')) return
      setMenu(null)
      setPicking(null)
    }
    document.addEventListener('mousedown', close)
    window.addEventListener('wheel', close, true)
    window.addEventListener('touchmove', close, true)
    return () => {
      document.removeEventListener('mousedown', close)
      window.removeEventListener('wheel', close, true)
      window.removeEventListener('touchmove', close, true)
    }
  }, [menu, picking])

  useEffect(() => {
    root.current?.querySelector('.slash .o.sel')?.scrollIntoView({ block: 'nearest' })
  }, [menu?.sel])

  // ---- keys -----------------------------------------------------------------------------------
  const menuKeys = (e: KeyboardEvent) => {
    if (!menu) return false
    const flat = items(menu).flatMap(([, list]) => list)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : flat.length - 1
      setMenu({ ...menu, sel: (menu.sel + step) % Math.max(flat.length, 1) })
      return true
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (flat[menu.sel]) choose(menu, flat[menu.sel][0])
      return true
    }
    if (e.key === 'Escape') {
      setMenu(null)
      return true
    }
    return false
  }

  const blockKeys = (e: KeyboardEvent, b: Draft) => {
    if (menuKeys(e)) return
    if (e.key === 'Enter') {
      e.preventDefault()
      addLine(indexOf(b.id) + 1)
    }
    if (e.key === 'Backspace' && b.t === 'line' && !(e.target as HTMLElement).textContent) {
      e.preventDefault()
      const at = indexOf(b.id)
      if (latest.current.blocks.length < 2) return
      const before = latest.current.blocks[at - 1]
      if (before) focus.current = before.id
      blocksTo((bs) => bs.filter((x) => x.id !== b.id))
    }
  }

  const optionKeys = (e: KeyboardEvent, b: Draft, i: number) => {
    const empty = !(e.target as HTMLElement).textContent
    const options = b.o ?? []
    if (e.key === 'Enter') {
      e.preventDefault()
      if (empty && options.length > 1) {
        const l = line()
        focus.current = l.id
        blocksTo((bs) => bs.flatMap((x) => (x.id === b.id ? [{ ...x, o: options.filter((_, n) => n !== i) }, l] : [x])))
        return
      }
      const added = option()
      focus.current = added.id
      patch(b.id, { o: [...options.slice(0, i + 1), added, ...options.slice(i + 1)] })
    }
    if (e.key === 'Backspace' && empty && options.length > 1) {
      e.preventDefault()
      focus.current = options[Math.max(0, i - 1)].id
      patch(b.id, { o: options.filter((_, n) => n !== i) })
    }
  }

  const typeOnLine = (b: Draft, v: string) => {
    if (v.startsWith('/')) {
      setMenu({ id: b.id, mode: 'add', filter: v.slice(1), sel: 0 })
      return
    }
    setMenu(null)
    // Anything else typed on an empty line is just text.
    if (v) {
      focus.current = b.id
      patch(b.id, { t: 'text', q: v })
    }
  }

  // ---- drawing --------------------------------------------------------------------------------
  const used = doc.services.map((k) => services.find((s) => s.key === k)).filter((s) => s !== undefined)
  const title = doc.name || 'Untitled form'
  const crumb = (
    <div className="crumb">
      <Link href="/team/forms">Forms</Link>
      <span>/</span>
      <b>{title}</b>
    </div>
  )

  if (preview) {
    const blocks = forPublishing(cleanBlocks(doc.blocks.filter((b) => b.t !== 'line')) ?? [])
    const monthly = used.some((s) => s.monthly)
    return (
      <div>
        <div className="bar">
          {crumb}
          <span className="sp" />
          <span className="state">Preview</span>
          <button type="button" className="btn-s" onClick={() => setPreview(false)}>
            Back to editing
          </button>
        </div>
        <div className="mx-auto max-w-xl px-6 py-12">
          <p className="text-[28px] font-semibold tracking-tight text-gray-900">{used[0]?.label ?? title}</p>
          <form className="mt-6 rounded-md border border-[#e7e2d3] bg-white p-6" onSubmit={(e) => e.preventDefault()}>
            <FormRenderer blocks={blocks}>
              <button type="submit" className="rounded bg-[#f7cf4a] px-4 py-2 text-sm font-semibold text-black hover:brightness-95">
                {monthly ? 'Finish setup' : 'Start This Service'}
              </button>
            </FormRenderer>
          </form>
        </div>
      </div>
    )
  }

  const pageNumber = (at: number) => doc.blocks.slice(0, at + 1).filter((b) => b.t === 'page').length
  const menuGroups = menu ? items(menu).filter(([, list]) => list.length) : []
  const menuOrder = menuGroups.flatMap(([, list]) => list.map(([t]) => t))

  return (
    <div ref={root}>
      <div className="bar">
        {crumb}
        <span className="sp" />
        {error && (
          <span role="alert" className="text-[13px] text-red-700">
            {error}
          </span>
        )}
        <span className="state">{state === 'live' ? 'Published' : state === 'changed' ? 'Unpublished changes' : 'Draft'}</span>
        <button type="button" className="btn-s" onClick={() => setPreview(true)}>
          Preview
        </button>
        <button type="button" className="btn-go" disabled={busy || state === 'live'} onClick={publish}>
          Publish
        </button>
      </div>

      <div className="doc">
        <div
          className="ftitle"
          data-f="title"
          data-ph="Form title"
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          spellCheck={false}
          ref={(el) => {
            if (el && el.textContent !== doc.name) el.textContent = doc.name
          }}
          onInput={(e) => {
            const name = (e.currentTarget.textContent ?? '').replace(/\n/g, ' ')
            change((d) => ({ ...d, name }))
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addLine(0)
            }
          }}
        />
        <div className="used">
          <span className="k">Used for</span>
          {used.map((s) => (
            <span key={s.key} className="tagx">
              {s.label}
              <button type="button" aria-label={`Remove ${s.label}`} onClick={() => change((d) => ({ ...d, services: d.services.filter((k) => k !== s.key) }))}>
                ×
              </button>
            </span>
          ))}
          <button type="button" className="addsvc" onClick={(e) => setPicking(picking ? null : placeFor(e.currentTarget))} onMouseDown={(e) => e.stopPropagation()}>
            + Service
          </button>
        </div>

        {doc.blocks.map((b, i) => {
          const tools = (
            <div className="tools2">
              {isQuestion(b.t) && (
                <span className={`req${b.req ? ' on' : ''}`} role="switch" aria-checked={b.req} tabIndex={0} onClick={() => patch(b.id, { req: !b.req })} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), patch(b.id, { req: !b.req }))}>
                  <span className="sw" />
                  Required
                </span>
              )}
              <button
                type="button"
                title="Duplicate"
                aria-label="Duplicate"
                onClick={() => blocksTo((bs) => bs.flatMap((x) => (x.id === b.id ? [x, { ...x, id: uid(), o: x.o?.map((o) => ({ ...o, id: uid() })) }] : [x])))}
              >
                <Icon d="copy" size={14} />
              </button>
              <button
                type="button"
                title="Delete"
                aria-label="Delete"
                onClick={() => blocksTo((bs) => (bs.length > 1 ? bs.filter((x) => x.id !== b.id) : [line()]))}
              >
                <Icon d="trash" size={14} />
              </button>
            </div>
          )
          const text = (ph: string) => (
            <Editable value={b.q} data-f={b.id} data-ph={ph} onText={(q) => patch(b.id, { q })} onKeyDown={(e) => blockKeys(e, b)} />
          )
          const star = b.req && <span className="star">*</span>
          const mark = b.t === 'one' ? 'r' : b.t === 'many' ? 'c' : 'n'

          return (
            <div
              key={b.id}
              data-block={b.id}
              className={`blk${b.t === 'page' ? ' pblk' : b.t === 'head' ? ' hblk' : b.t === 'text' ? ' tblk' : ''}${over === b.id ? ' over' : ''}${dragging === b.id ? ' drag' : ''}`}
              onDragOver={(e) => {
                if (!dragging) return
                e.preventDefault()
                setOver(b.id)
              }}
              onDrop={(e) => {
                e.preventDefault()
                const from = dragging
                setDragging(null)
                setOver(null)
                if (!from || from === b.id) return
                blocksTo((bs) => {
                  const moved = bs.find((x) => x.id === from)
                  if (!moved) return bs
                  const rest = bs.filter((x) => x.id !== from)
                  const at = rest.findIndex((x) => x.id === b.id)
                  return [...rest.slice(0, at), moved, ...rest.slice(at)]
                })
              }}
            >
              <div className="gut">
                <button
                  type="button"
                  title="Add a block"
                  aria-label="Add a block"
                  onClick={() => {
                    const l = addLine(i + 1)
                    setMenu({ id: l.id, mode: 'add', filter: '', sel: 0 })
                  }}
                >
                  <Icon d="plus" size={14} />
                </button>
                <button
                  type="button"
                  className="grip"
                  draggable
                  title="Drag to move, click for options"
                  aria-label="Move or change"
                  onClick={() => {
                    if (b.t !== 'page' && b.t !== 'line') setMenu({ id: b.id, mode: 'turn', filter: '', sel: 0 })
                  }}
                  onDragStart={(e) => {
                    setDragging(b.id)
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', b.id)
                    const host = e.currentTarget.closest('.blk')
                    if (host) e.dataTransfer.setDragImage(host, 60, 10)
                  }}
                  onDragEnd={() => {
                    setDragging(null)
                    setOver(null)
                  }}
                >
                  <Icon d="grip" size={14} />
                </button>
              </div>

              {b.t === 'line' ? (
                <div className="empty-line">
                  <Editable
                    value={b.q}
                    data-f={b.id}
                    data-ph="Type / to add a block"
                    style={{ display: 'block' }}
                    onText={(v) => typeOnLine(b, v)}
                    onKeyDown={(e) => blockKeys(e, b)}
                  />
                </div>
              ) : b.t === 'page' ? (
                <div className="line">
                  <span className="pno">Page {pageNumber(i)}</span>
                  <span className="pname">{text('Page name')}</span>
                  <span className="rule" />
                  {tools}
                </div>
              ) : b.t === 'head' ? (
                <div className="qrow">
                  <div className="h">{text('Heading')}</div>
                  {tools}
                </div>
              ) : b.t === 'text' ? (
                <div className="qrow">
                  <div className="t">{text('Text')}</div>
                  {tools}
                </div>
              ) : b.t === 'check' ? (
                <div className="qrow">
                  <div className="q yn">
                    <span className="mk c" />
                    <span>
                      {text('Question')}
                      {star}
                    </span>
                  </div>
                  {tools}
                </div>
              ) : (
                <>
                  <div className="qrow">
                    <div className="q">
                      {text('Question')}
                      {star}
                    </div>
                    {tools}
                  </div>
                  {isChoice(b.t) ? (
                    <div className="opts2">
                      {(b.o ?? []).map((o, n) => (
                        <div key={o.id} className="op">
                          <span className={`mk ${mark}`}>{b.t === 'drop' ? `${n + 1}.` : ''}</span>
                          <Editable
                            value={o.name}
                            data-f={o.id}
                            data-ph="Option"
                            onText={(name) => patch(b.id, { o: b.o?.map((x) => (x.id === o.id ? { ...x, name } : x)) })}
                            onKeyDown={(e) => optionKeys(e, b, n)}
                          />
                          <button type="button" className="del" aria-label="Remove option" onClick={() => (b.o?.length ?? 0) > 1 && patch(b.id, { o: b.o?.filter((x) => x.id !== o.id) })}>
                            ×
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        className="addop"
                        onClick={() => {
                          const added = option()
                          focus.current = added.id
                          patch(b.id, { o: [...(b.o ?? []), added] })
                        }}
                      >
                        <span className={`mk ${mark}`} />
                        Add option
                      </button>
                    </div>
                  ) : b.t === 'long' ? (
                    <div className="ghost long" />
                  ) : b.t === 'file' ? (
                    <div className="drop">
                      <Icon d="file" />
                      Upload files
                    </div>
                  ) : (
                    <div className={`ghost${b.t === 'num' || b.t === 'date' ? ' short' : ''}`}>{['num', 'date', 'email', 'link'].includes(b.t) && <Icon d={b.t} />}</div>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>

      {menu && (
        <div ref={menuBox} className="slash show" style={{ position: 'fixed' }}>
          {!menuGroups.length && <div className="gh">No match</div>}
          {menuGroups.map(([heading, list]) => (
            <div key={heading}>
              <div className="gh">{heading}</div>
              {list.map(([t, name]) => (
                <div key={t} className={`o${menuOrder.indexOf(t) === menu.sel ? ' sel' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(menu, t)}>
                  <Icon d={t} />
                  {name}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {picking && (
        <div className="slash show" style={{ position: 'fixed', top: picking.top, left: picking.left }}>
          {services
            .filter((s) => !doc.services.includes(s.key))
            .map((s) => (
              <div
                key={s.key}
                className="o"
                onClick={() => {
                  setPicking(null)
                  change((d) => ({ ...d, services: [...d.services, s.key] }))
                }}
              >
                {s.label}
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
