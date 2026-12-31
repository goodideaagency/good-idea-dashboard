import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { SubmitButton } from '@/components/submit-button'
import { completeNewClientSetup } from './actions'
import { PageFrame } from '@/components/page-frame'
import { FORM_INPUT, FORM_LABEL, FORM_SUBMIT } from '@/lib/form-styles'

// The one thing signup deliberately didn't ask for: who is this managed
// service actually for. Lands here right after payment, before the
// service's own detailed intake questions.
export default async function NewClientSetupPage({
  searchParams,
}: {
  searchParams: Promise<{ price_id?: string; error?: string }>
}) {
  const { price_id, error } = await searchParams
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  if (!price_id) redirect('/dashboard')

  return (
    <PageFrame narrow title="Tell us about the account">
      <p className="mt-1 text-sm text-gray-500">
        Payment received -- just need a couple of details to get this started.
      </p>

      <div className="mt-6">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <form action={completeNewClientSetup} className="space-y-5">
          <input type="hidden" name="price_id" value={price_id} />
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

          <div className="flex justify-end pt-4">
            <SubmitButton
              pendingText="Continuing…"
              className={FORM_SUBMIT}
            >
              Continue
            </SubmitButton>
          </div>
        </form>
      </div>
    </PageFrame>
  )
}
