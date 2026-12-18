import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { listStaffDirectory, listStatuses, listVisibleAccounts, listVisibleAgencies } from '@/lib/team-data'
import { SubmitButton } from '@/components/submit-button'
import { createProject } from '../../actions'

const inputCls =
  'mt-1 w-full border border-[#e7e2d3] bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900'

export default async function NewProjectPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  const { error } = await searchParams

  if (!ctx.can('assign_and_set_due')) {
    return (
      <div>
        <h1 className="text-2xl">New project</h1>
        <p className="mt-4 text-sm text-gray-600">
          Your role cannot create projects. Ask an account manager or an admin.
        </p>
        <Link href="/team" className="mt-4 inline-block text-sm underline underline-offset-2">
          Back to projects
        </Link>
      </div>
    )
  }

  const [agencies, accounts, statuses, staff] = await Promise.all([
    listVisibleAgencies(),
    listVisibleAccounts(),
    listStatuses('client'),
    listStaffDirectory(),
  ])
  const clientsByAgency = agencies
    .map((a) => ({ agency: a, clients: accounts.filter((c) => c.agency_id === a.id && !c.archived) }))
    .filter((g) => g.clients.length > 0)

  return (
    <div className="max-w-xl">
      <Link href="/team" className="text-sm text-gray-600 underline underline-offset-2">
        ← Projects
      </Link>
      <h1 className="mt-3 text-2xl">New project</h1>
      <p className="mt-1 text-sm text-gray-500">
        One project holds both the client-facing side and the internal side. You can fill in the rest on the project page.
      </p>

      {error && <p className="mt-4 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <form action={createProject} className="mt-6 space-y-4">
        <label className="block text-sm font-medium text-gray-700">
          Client
          <select name="account_id" required defaultValue="" className={inputCls}>
            <option value="" disabled>
              Choose a client…
            </option>
            {clientsByAgency.map(({ agency, clients }) => (
              <optgroup key={agency.id} label={agency.name}>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Title
          <input name="title" required maxLength={200} placeholder="For example: Monthly PPC management" className={inputCls} />
        </label>
        <label className="block text-sm font-medium text-gray-700">
          Service <span className="font-normal text-gray-500">(optional)</span>
          <input name="service_key" maxLength={80} placeholder="For example: white_label_ppc" className={inputCls} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-gray-700">
            Client status
            <select name="status_id" defaultValue={statuses.find((s) => s.key === 'to_do')?.id} className={inputCls}>
              {statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Client due date <span className="font-normal text-gray-500">(optional)</span>
            <input type="date" name="due" className={inputCls} />
          </label>
        </div>
        <label className="block text-sm font-medium text-gray-700">
          Person the agency sees <span className="font-normal text-gray-500">(optional)</span>
          <select name="assignee_id" defaultValue="" className={inputCls}>
            <option value="">Nobody yet</option>
            {staff.map((s) => (
              <option key={s.user_id} value={s.user_id}>
                {s.display_name}
              </option>
            ))}
          </select>
        </label>
        <SubmitButton
          pendingText="Creating…"
          className="bg-[#f7cf4a] px-5 py-2 text-sm font-semibold text-black hover:brightness-95 disabled:opacity-60"
        >
          Create project
        </SubmitButton>
      </form>
    </div>
  )
}
