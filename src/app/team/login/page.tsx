import Link from 'next/link'
import { teamLogin } from './actions'
import { safeTeamNextPath } from '@/lib/safe-next'
import { Logo } from '@/components/logo'
import { SubmitButton } from '@/components/submit-button'

const inputCls =
  'mt-1 w-full rounded-lg border border-[#e7e2d3] px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900'

export default async function TeamLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>
}) {
  const { error, next: rawNext } = await searchParams
  // Where they were headed before being sent here; checked again on submit.
  const next = safeTeamNextPath(rawNext)

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-sm ring-1 ring-[#ece7d8]">
        <div className="flex items-center gap-2">
          <Logo height={22} />
          <span className="rounded-full border border-[#e7e2d3] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-gray-500">
            Team
          </span>
        </div>
        <p className="mt-2 text-sm text-gray-500">Sign in to the team workspace.</p>

        {error && (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}

        <form className="mt-6 space-y-4" action={teamLogin}>
          {next && <input type="hidden" name="next" value={next} />}
          <div>
            <label className="block text-sm font-medium text-gray-700" htmlFor="email">
              Email
            </label>
            <input id="email" name="email" type="email" required autoComplete="email" className={inputCls} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              className={inputCls}
            />
          </div>
          <SubmitButton
            pendingText="Logging in…"
            className="w-full rounded-lg bg-[#f7cf4a] px-4 py-2 text-sm font-semibold text-black hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Log in
          </SubmitButton>
        </form>

        <p className="mt-4 text-center text-xs text-gray-500">
          Looking for your agency account?{' '}
          <Link href="/login" className="text-gray-900 underline underline-offset-2">
            Agency login
          </Link>
        </p>
      </div>
    </main>
  )
}
