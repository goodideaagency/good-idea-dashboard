'use client'

// The form an agency fills in, drawn from builder blocks. Also the builder's preview.
// A form with more than one page is shown one step at a time; `children` (the submit area) appears
// on the last step. Every step stays in the page so the whole form posts together.

import { useRef, useState, type ReactNode } from 'react'
import { fieldType, MAX_FILE_BYTES, toPages, type Block } from '@/lib/forms'
import { FORM_FILE, FORM_INPUT, FORM_LABEL } from '@/lib/form-styles'

// `draft` is a previously autosaved answer (see lib/form-drafts.ts): the plain string(s) the browser
// would have posted.
function Control({ b, draft }: { b: Block; draft?: unknown }) {
  const id = `field-${b.id}`
  const name = `field_${b.id}`
  if (b.t === 'check') {
    return <input id={id} name={name} type="checkbox" required={b.req} defaultChecked={draft === 'on'} className="mt-0.5 h-4 w-4 flex-none accent-[#1a1a1a]" />
  }
  if (b.t === 'file') {
    return (
      <input
        id={id}
        name={name}
        type="file"
        required={b.req}
        className={FORM_FILE}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.setCustomValidity(file && file.size > MAX_FILE_BYTES ? 'Files must be under 4 MB.' : '')
          e.target.reportValidity()
        }}
      />
    )
  }
  const value = typeof draft === 'string' ? draft : undefined
  if (b.t === 'drop') {
    return (
      <select id={id} name={name} required={b.req} defaultValue={value ?? ''} className={FORM_INPUT}>
        <option value="">Select...</option>
        {b.o?.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    )
  }
  if (b.t === 'long') return <textarea id={id} name={name} rows={4} required={b.req} defaultValue={value} className={`${FORM_INPUT} min-h-24 resize-y`} />
  const type = b.t === 'short' ? 'text' : fieldType(b.t)
  return <input id={id} name={name} type={type} required={b.req} defaultValue={value} className={FORM_INPUT} />
}

function Choices({ b, draft }: { b: Block; draft?: unknown }) {
  const several = b.t === 'many'
  const checked = Array.isArray(draft) ? draft : draft ? [draft] : []
  // HTML cannot require "at least one of these", so a required pick-several says so itself.
  const enforce = (set: HTMLFieldSetElement) => {
    const boxes = Array.from(set.querySelectorAll('input'))
    boxes[0]?.setCustomValidity(boxes.some((x) => x.checked) ? '' : 'Pick at least one.')
  }
  return (
    <fieldset ref={(el) => void (el && several && b.req && enforce(el))} onChange={(e) => several && b.req && enforce(e.currentTarget)}>
      <legend className={FORM_LABEL}>
        {b.q}
        {b.req && <Star />}
      </legend>
      <div className="space-y-1.5">
        {b.o?.map((o) => (
          <label key={o.id} className="flex cursor-pointer items-start gap-2.5 text-sm text-gray-800">
            <input
              type={several ? 'checkbox' : 'radio'}
              name={`field_${b.id}`}
              value={o.id}
              required={!several && b.req}
              defaultChecked={checked.includes(o.id)}
              className="mt-0.5 h-4 w-4 flex-none accent-[#1a1a1a]"
            />
            {o.name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Star() {
  return (
    <span className="ml-1 text-[#d9453b]" aria-hidden>
      *
    </span>
  )
}

function Item({ b, draft }: { b: Block; draft?: unknown }) {
  if (b.t === 'text') return <p className="whitespace-pre-line text-sm text-gray-600">{b.q}</p>
  if (b.t === 'one' || b.t === 'many') return <Choices b={b} draft={draft} />
  // A single checkbox sits beside its own words.
  if (b.t === 'check') {
    return (
      <label className="flex cursor-pointer items-start gap-2.5 text-sm font-medium text-gray-900" htmlFor={`field-${b.id}`}>
        <Control b={b} draft={draft} />
        <span>
          {b.q}
          {b.req && <Star />}
        </span>
      </label>
    )
  }
  return (
    <div>
      <label className={FORM_LABEL} htmlFor={`field-${b.id}`}>
        {b.q}
        {b.req && <Star />}
      </label>
      <Control b={b} draft={draft} />
    </div>
  )
}

export function FormRenderer({
  blocks,
  defaultValues,
  children,
}: {
  blocks: Block[]
  defaultValues?: Record<string, unknown>
  children?: ReactNode
}) {
  const pages = toPages(blocks)
  const [current, setCurrent] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const multi = pages.length > 1
  const step = Math.min(current, Math.max(pages.length - 1, 0))
  const last = step === pages.length - 1 || !multi

  const go = (to: number) => {
    setCurrent(to)
    root.current?.scrollIntoView({ block: 'start' })
  }
  const next = () => {
    const controls = root.current?.querySelectorAll<HTMLInputElement>(`[data-page="${step}"] :is(input, select, textarea)`)
    const bad = Array.from(controls ?? []).find((c) => !c.checkValidity())
    if (bad) bad.reportValidity()
    else go(step + 1)
  }

  return (
    <div
      ref={root}
      className="space-y-5"
      onKeyDown={(e) => {
        const t = e.target as HTMLElement
        if (!last && e.key === 'Enter' && t.tagName === 'INPUT') {
          e.preventDefault()
          next()
        }
      }}
      onInvalid={(e) => {
        // A missed answer on a step that is not showing: go back to it.
        const field = e.target as HTMLInputElement
        const page = field.closest<HTMLElement>('[data-page]')
        if (page?.hidden) {
          setCurrent(Number(page.dataset.page))
          setTimeout(() => field.reportValidity(), 0)
        }
      }}
    >
      {multi && (
        <div>
          <div className="flex gap-1.5">
            {pages.map((_, i) => (
              <span key={i} className={`h-1 flex-1 rounded-full ${i <= step ? 'bg-[#f7cf4a]' : 'bg-[#ece7d8]'}`} />
            ))}
          </div>
          <p className="mt-2 font-mono text-xs uppercase tracking-wide text-gray-400">
            Step {step + 1} of {pages.length}
          </p>
        </div>
      )}
      {pages.map((p, i) => (
        <div key={i} data-page={i} hidden={multi && i !== step} className="space-y-7">
          {multi && p.title && <h2 className="text-[22px] font-semibold leading-7 text-gray-900 [font-family:var(--font-archivo),sans-serif]">{p.title}</h2>}
          {p.groups
            .filter((g) => g.items.length > 0)
            .map((g, j) => (
              <div key={j}>
                {g.title && <h3 className="text-lg font-semibold leading-6 text-gray-900 [font-family:var(--font-archivo),sans-serif]">{g.title}</h3>}
                <div className={`space-y-5 ${g.title ? 'mt-4' : ''}`}>
                  {g.items.map((b) => (
                    <Item key={b.id} b={b} draft={defaultValues?.[`field_${b.id}`]} />
                  ))}
                </div>
              </div>
            ))}
        </div>
      ))}
      {multi && (
        <div className="flex justify-between pt-4">
          {step > 0 ? (
            <button type="button" onClick={() => go(step - 1)} className="rounded border border-[#e7e2d3] bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-[#f6f1e4]">
              Back
            </button>
          ) : (
            <span />
          )}
          {!last && (
            <button type="button" onClick={next} className="rounded bg-[#f7cf4a] px-4 py-2 text-sm font-semibold text-black hover:brightness-95">
              Next
            </button>
          )}
        </div>
      )}
      <div hidden={!last} className="space-y-5">
        {children}
      </div>
    </div>
  )
}
