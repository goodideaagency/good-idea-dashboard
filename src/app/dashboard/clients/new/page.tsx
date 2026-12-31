import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { SubmitButton } from '@/components/submit-button'
import { createClientProfile } from '../actions'
import { PageFrame } from '@/components/page-frame'
import { FORM_INPUT, FORM_LABEL, FORM_SUBMIT } from '@/lib/form-styles'

export default async function NewClientProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>
}) {
  const { error, next } = await searchParams
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const backHref = next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard/clients'

  return (
    <PageFrame narrow title="New client profile" crumbs={[{ label: backHref.startsWith('/dashboard/request') ? 'Services' : 'My Clients', href: backHref }]}>
      <p className="mt-1 text-sm text-gray-500">
        No payment required -- add this once, then use it for any service you request.
      </p>

      <div className="mt-6">
        {error && <p className="mb-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <form action={createClientProfile} className="space-y-5">
          {next && <input type="hidden" name="next" value={next} />}
          <div>
            <label className={FORM_LABEL} htmlFor="name">
              Client company name<span className="ml-1 text-[#d9453b]" aria-hidden>*</span>
            </label>
            <input id="name" name="name" type="text" required placeholder="Joe's Plumbing" className={FORM_INPUT} />
          </div>
          <div>
            <label className={FORM_LABEL} htmlFor="website">
              Website
            </label>
            <input id="website" name="website" type="text" placeholder="joesplumbing.com" className={FORM_INPUT} />
          </div>
          <p className="text-xs text-gray-400">
            You can upload a logo and other files once the profile is created.
          </p>
          <div className="flex justify-end pt-4">
            <SubmitButton
              pendingText="Creating…"
              className={FORM_SUBMIT}
            >
              Create profile
            </SubmitButton>
          </div>
        </form>
      </div>
    </PageFrame>
  )
}
