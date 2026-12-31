'use client'

// Admin -> Products: the live admin's Products page in the team design.

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from 'react'
import { saveProduct, saveTopup, type SaveState } from '@/app/team/(workspace)/products/actions'
import { isShown, priceLabel, type ProductCardData, type ProductGroups } from '@/lib/products'
import './board.css'
import './board.generated.css'
import './products.css'

const START: SaveState = { saved: 0, error: null }

function Head({ product, testMode }: { product: ProductCardData; testMode: boolean }) {
  return (
    <div className="who">
      <h3>{product.name}</h3>
      <p className="price">{priceLabel(product.prices)}</p>
      <a className="pid" href={`https://dashboard.stripe.com/${testMode ? 'test/' : ''}products/${product.id}`} target="_blank" rel="noopener noreferrer">
        {product.id}
      </a>
    </div>
  )
}

// The form keeps what was typed after saving (React would otherwise reset it to the old values).
function useSave(action: (state: SaveState, data: FormData) => Promise<SaveState>) {
  const [state, run, pending] = useActionState(action, START)
  // Which save the person has edited since, so "Saved" goes away as soon as they change something.
  const [editedAfter, setEditedAfter] = useState(0)
  return {
    pending,
    error: state.error,
    label: pending ? 'Saving…' : !state.error && state.saved > editedAfter ? 'Saved' : 'Save',
    formProps: {
      onSubmit: (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        startTransition(() => run(data))
      },
      onChange: () => setEditedAfter(state.saved),
    },
  }
}

function Foot({ label, pending, error }: { label: string; pending: boolean; error: string | null }) {
  return (
    <div className="foot">
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="save" disabled={pending}>
        {label}
      </button>
    </div>
  )
}

function ProductForm({ product, agencyNames, testMode, oneOff = false }: { product: ProductCardData; agencyNames: string[]; testMode: boolean; oneOff?: boolean }) {
  const { formProps, ...foot } = useSave(saveProduct)
  const [all, setAll] = useState(product.visibleToAll)
  const [only, setOnly] = useState(() => {
    // A saved name matching no agency still shows in the label, as on the live page. Saving drops it.
    const canonical = new Map(agencyNames.map((n) => [n.toLowerCase(), n]))
    return product.agencies.map((a) => canonical.get(a.toLowerCase()) ?? a)
  })
  const names = foot.label === 'Saved' ? only.filter((n) => agencyNames.includes(n)) : only
  const state = isShown({ visibleToAll: all, agencies: names })
    ? all
      ? { color: 'green', text: 'Visible to all' }
      : { color: 'amber', text: `Only: ${names.join(', ')}` }
    : { color: 'gray', text: 'Hidden' }

  return (
    <form className="pcard" {...formProps}>
      <input type="hidden" name="product_id" value={product.id} />
      {oneOff && <input type="hidden" name="one_off" value="true" />}
      <div className="top">
        <Head product={product} testMode={testMode} />
        <span className={`pill l ${state.color}`} title={state.text}>
          {state.text}
        </span>
      </div>

      <label className="chk">
        <input type="checkbox" name="visible" checked={all} onChange={(e) => setAll(e.target.checked)} />
        <span>
          Show to <strong>all</strong> agencies
        </span>
      </label>

      {agencyNames.length > 0 && (
        <div className="fld">
          <p className="gl">Or only these agencies</p>
          <div className="names">
            {agencyNames.map((name) => (
              <label key={name} className="chk">
                <input type="checkbox" name="agency" value={name} checked={only.includes(name)} onChange={(e) => setOnly((list) => (e.target.checked ? [...list, name] : list.filter((n) => n !== name)))} />
                <span>{name}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {!oneOff && (
        <>
          <label className="fld">
            <span className="gl">Redirect after purchase (optional)</span>
            <input type="url" name="onboarding_url" defaultValue={product.onboardingUrl} placeholder="https://itsgoodidea.com/onboarding" />
            <span className="help">Where buyers land after paying for this plan. Leave blank to send them to their dashboard.</span>
          </label>
          <label className="fld">
            <span className="gl">Credits per cycle (optional)</span>
            <input type="number" min={0} step={1} name="credits_per_cycle" className="short" defaultValue={product.creditsPerCycle} placeholder="e.g. 10" />
            <span className="help">Agency credits granted on signup and every successful renewal. Leave blank if this plan doesn&apos;t grant credits.</span>
          </label>
        </>
      )}
      <Foot {...foot} />
    </form>
  )
}

function TopupForm({ product, testMode }: { product: ProductCardData; testMode: boolean }) {
  const { formProps, ...foot } = useSave(saveTopup)
  return (
    <form className="pcard" {...formProps}>
      <input type="hidden" name="product_id" value={product.id} />
      <Head product={product} testMode={testMode} />
      <label className="fld">
        <span className="gl">Credits granted</span>
        <input type="number" min={0} step={1} name="credit_amount" className="short" defaultValue={product.creditAmount} placeholder="e.g. 5" />
        <span className="help">Blank or 0 hides this from the credit top-up list.</span>
      </label>
      <Foot {...foot} />
    </form>
  )
}

// Closing a group only hides it, so anything typed but not yet saved is kept.
function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <section className={open ? undefined : 'shut'}>
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="caret">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden>
              <path d="M5.5 8.5h13L12 16z" />
            </svg>
          </span>
          {title}
          <span className="cnt">{count}</span>
        </button>
      </h2>
      <div className="secb">{children}</div>
    </section>
  )
}

export function ProductBoard({ data }: { data: (ProductGroups & { agencyNames: string[]; testMode: boolean }) | null }) {
  if (!data)
    return (
      <div className="page">
        <h1>Products</h1>
        <p className="none">Products could not be loaded from Stripe. Refresh the page to try again.</p>
      </div>
    )

  const { agencyNames, testMode } = data
  const sections = [
    ['Active', data.active, false],
    ['Inactive', data.inactive, false],
    ['One-off projects', data.oneOff, true],
  ] as const

  return (
    <div className="page">
      <h1>Products</h1>
      <p className="lead">A product only appears in an agency&apos;s &ldquo;Add account&rdquo; plan list if you show it here. Turn everything off to hide it completely.</p>
      {data.active.length + data.inactive.length === 0 && <p className="none">No active recurring products found in Stripe.</p>}

      {sections.map(
        ([title, list, oneOff]) =>
          list.length > 0 && (
            <Group key={title} title={title} count={list.length}>
              <div className="grid">
                {list.map((p) => (
                  <ProductForm key={p.id} product={p} agencyNames={agencyNames} testMode={testMode} oneOff={oneOff} />
                ))}
              </div>
            </Group>
          )
      )}

      {data.topups.length > 0 && (
        <Group title="Credit top-ups (one-time)" count={data.topups.length}>
          <p className="note">Shown to any agency with an active credit-granting subscription, regardless of the visibility settings above.</p>
          <div className="grid">
            {data.topups.map((p) => (
              <TopupForm key={p.id} product={p} testMode={testMode} />
            ))}
          </div>
        </Group>
      )}
    </div>
  )
}
