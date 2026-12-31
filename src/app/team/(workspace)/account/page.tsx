import { redirect } from 'next/navigation'
import { getTeamContext, ROLE_LABEL } from '@/lib/team-auth'
import { sendMyPasswordLink, updateMyName } from './actions'
import { PhotoUpload } from '@/components/photo-upload'
import { loadPhotos } from '@/lib/photos'

const inputCls = 'w-full rounded border border-[#e7e2d3] bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900'
const button = 'rounded bg-[#f7cf4a] px-4 py-2 font-sans! text-sm font-semibold normal-case! tracking-normal! text-black hover:brightness-95'
const label = 'text-xs font-mono uppercase tracking-wide text-gray-400'

export default async function TeamAccountPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { error, saved } = await searchParams
  const { mine } = await loadPhotos({ userId: ctx.userId, team: true })

  return (
    <div>
      <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">Account details</h1>
      <div className="mt-6 max-w-xl">
        {error && <p className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {saved && !error && <p className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{saved}</p>}

        <section className="border-t border-[#f0ece0] py-5">
          <p className={label}>Profile photo</p>
          <PhotoUpload photo={mine} initial={ctx.displayName.trim().charAt(0).toUpperCase() || '?'} />
        </section>
        <section className="border-t border-[#f0ece0] py-5">
          <p className={label}>Your name</p>
          <form action={updateMyName} className="mt-2 flex gap-3">
            <input name="name" required maxLength={80} defaultValue={ctx.displayName} aria-label="Your name" className={inputCls} />
            <button className={button}>Save</button>
          </form>
        </section>
        <section className="border-t border-[#f0ece0] py-5">
          <p className={label}>Email address</p>
          <p className="mt-2 text-sm text-gray-900">{ctx.email}</p>
        </section>
        <section className="border-t border-[#f0ece0] py-5">
          <p className={label}>Role</p>
          <p className="mt-2 text-sm text-gray-900">{ROLE_LABEL[ctx.role]}</p>
        </section>
        <section className="border-t border-[#f0ece0] py-5">
          <p className={label}>Password</p>
          <form action={sendMyPasswordLink} className="mt-2">
            <button className={button}>Send password reset email</button>
          </form>
        </section>
      </div>
    </div>
  )
}
