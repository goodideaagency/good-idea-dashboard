'use client'

import { useState } from 'react'
import { SubmitButton } from '@/components/submit-button'
import { FORM_FIXED, FORM_INPUT, FORM_LABEL, FORM_SUBMIT } from '@/lib/form-styles'

type Plan = { id: string; label: string }
type Acct = { id: string; name: string }

function toggleCls(active: boolean) {
  return `rounded px-3 py-1.5 text-sm font-mono uppercase tracking-wide ${
    active
      ? 'bg-gray-900 text-white'
      : 'border border-[#e7e2d3] text-gray-700 hover:bg-[#f6f1e4]'
  }`
}

function NewClientFields() {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label className={FORM_LABEL} htmlFor="name">
          Business name<span className="ml-1 text-[#d9453b]" aria-hidden>*</span>
        </label>
        <input id="name" name="name" type="text" required placeholder="Joe's Plumbing" className={FORM_INPUT} />
      </div>
      <div>
        <label className={FORM_LABEL} htmlFor="website">
          Website
        </label>
        <input id="website" name="website" type="text" placeholder="joesplumbing.com" className={FORM_INPUT} />
      </div>
    </div>
  )
}

// Adds a service. On the dashboard the user picks an existing client or creates
// a new one; on an account page the account is fixed (fixedAccountId) so only a
// plan is chosen. Submits to a checkout server action passed by the parent.
export function AddServiceForm({
  action,
  plans,
  accounts,
  fixedAccountId,
  defaultPlanId,
}: {
  action: (formData: FormData) => void | Promise<void>
  plans: Plan[]
  accounts: Acct[]
  fixedAccountId?: string
  defaultPlanId?: string
}) {
  const [mode, setMode] = useState<'existing' | 'new'>(
    accounts.length > 0 ? 'existing' : 'new'
  )

  if (plans.length === 0) {
    return (
      <p className="text-sm text-gray-500">
        No plans available for your account yet. Contact Good Idea to get set up.
      </p>
    )
  }

  const showToggle = !fixedAccountId && accounts.length > 0
  const showExisting = !fixedAccountId && accounts.length > 0 && mode === 'existing'
  const showNew = !fixedAccountId && !showExisting

  // Coming from /dashboard/request, a specific plan was already chosen --
  // show it as a locked confirmation instead of making the client pick
  // again from a list. Falls back to the full picker if that plan id
  // doesn't actually match one of the plans passed in.
  const lockedPlan = defaultPlanId ? plans.find((p) => p.id === defaultPlanId) : undefined

  return (
    <form action={action} className="space-y-5">
      {fixedAccountId && <input type="hidden" name="account_id" value={fixedAccountId} />}

      {showToggle && (
        <div className="flex gap-2">
          <button type="button" onClick={() => setMode('existing')} className={toggleCls(mode === 'existing')}>
            Existing account
          </button>
          <button type="button" onClick={() => setMode('new')} className={toggleCls(mode === 'new')}>
            New account
          </button>
        </div>
      )}

      {showExisting && (
        <div>
          <label className={FORM_LABEL} htmlFor="account_id">
            Account
          </label>
          <select
            id="account_id"
            name="account_id"
            required
            defaultValue={accounts[0].id}
            className={FORM_INPUT}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {showNew && <NewClientFields />}

      {lockedPlan ? (
        <div>
          <p className={FORM_LABEL}>Service</p>
          <input type="hidden" name="priceId" value={lockedPlan.id} />
          <div className={FORM_FIXED}>
            {lockedPlan.label}
          </div>
        </div>
      ) : (
        <div>
          <p className={FORM_LABEL}>Choose a plan</p>
          <div className="space-y-2">
            {plans.map((plan, i) => (
              <label
                key={plan.id}
                className="flex cursor-pointer items-center gap-3 rounded border border-[#e7e2d3] px-3 py-2 text-sm has-[:checked]:border-gray-900 has-[:checked]:bg-gray-50"
              >
                <input type="radio" name="priceId" value={plan.id} defaultChecked={i === 0} required />
                <span className="text-gray-900">{plan.label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end pt-4">
        <SubmitButton
          pendingText="Redirecting to payment…"
          className={FORM_SUBMIT}
        >
          {lockedPlan ? 'Continue to payment' : 'Add & continue to payment'}
        </SubmitButton>
      </div>
    </form>
  )
}
