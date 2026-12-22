import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { StatusPill } from '@/components/status-pill'
import { LogoUploader } from '@/components/logo-uploader'
import { AccountFiles } from '@/components/account-files'
import { SubmitButton } from '@/components/submit-button'
import { listProjectTasksForAgency } from '@/lib/projects'
import type { AccountFileRow } from '@/components/account-files'
import { updateClientProfile, setAccountArchived } from '../actions'

const inputCls =
  'mt-1 w-full border border-[#e7e2d3] px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900'

type AccountRow = {
  id: string
  name: string
  website: string | null
  logo_url: string | null
  archived: boolean
}

export default async function ClientProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ error?: string }>
}) {
  const { id } = await params
  const { error } = await searchParams
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // Row-level security ensures this only returns an account in the user's agency.
  const { data: account } = await supabase
    .from('accounts')
    .select('id, name, website, logo_url, archived')
    .eq('id', id)
    .maybeSingle<AccountRow>()

  if (!account) redirect('/dashboard/clients')

  // Projects and files both come from the workspace's own tables. Row rules mean only this agency's
  // own data is ever returned.
  const loaded = await listProjectTasksForAgency()
    .then((r) => ({ failed: false, tasks: r.tasks.filter((t) => t.accountId === account.id) }))
    .catch(() => ({ failed: true, tasks: [] as Awaited<ReturnType<typeof listProjectTasksForAgency>>['tasks'] }))
  const projectsFailed = loaded.failed
  const projectTasks = loaded.tasks
  const { data: fileRows } = await supabase
    .from('account_files')
    .select('id, file_name, size_bytes, uploader_name, uploaded_at, uploaded_by')
    .eq('account_id', account.id)
    .eq('status', 'ready')
    .order('uploaded_at', { ascending: false })
  const files: AccountFileRow[] = (fileRows ?? []).map((f) => ({
    id: f.id as string,
    file_name: f.file_name as string,
    size_bytes: Number(f.size_bytes),
    uploader_name: f.uploader_name as string,
    uploaded_at: f.uploaded_at as string,
    mine: f.uploaded_by === user.id,
  }))

  return (
    <div>
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">{account.name}</h1>
            {account.archived && (
              <span className="rounded border border-[#e7e2d3] bg-white px-2 py-0.5 text-xs text-gray-500">
                Archived
              </span>
            )}
          </div>
          {account.website && <p className="mt-1 text-sm text-gray-500">{account.website}</p>}
        </div>
        <div className="flex items-center gap-2">
          <form action={setAccountArchived}>
            <input type="hidden" name="account_id" value={account.id} />
            <input type="hidden" name="archived" value={account.archived ? 'false' : 'true'} />
            <SubmitButton
              pendingText="Working…"
              className="rounded border border-[#e7e2d3] bg-white px-3 py-1.5 text-sm text-gray-700 hover:border-gray-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {account.archived ? 'Restore client' : 'Archive client'}
            </SubmitButton>
          </form>
          <Link
            href="/dashboard/clients"
            className="text-sm text-gray-700 hover:text-gray-900 font-mono uppercase tracking-wide"
          >
            Back
          </Link>
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      <div className="mx-auto mt-8 max-w-3xl">
        <p className="text-xs font-mono uppercase tracking-wide text-gray-400">Client profile</p>
        <div className="mt-4 bg-white p-5 rounded-md border border-[#e7e2d3]">
          <LogoUploader accountId={account.id} currentUrl={account.logo_url} />

          <form action={updateClientProfile} className="mt-6 grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="account_id" value={account.id} />
            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="name">
                Client company name
              </label>
              <input
                id="name"
                name="name"
                type="text"
                required
                defaultValue={account.name}
                className={inputCls}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700" htmlFor="website">
                Website
              </label>
              <input
                id="website"
                name="website"
                type="text"
                defaultValue={account.website ?? ''}
                className={inputCls}
              />
            </div>
            <div className="sm:col-span-2">
              <SubmitButton
                pendingText="Saving…"
                className="rounded bg-[#f7cf4a] px-4 py-2 text-sm font-semibold text-black hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Save profile
              </SubmitButton>
            </div>
          </form>
        </div>

        <p className="mt-10 text-xs font-mono uppercase tracking-wide text-gray-400">Files</p>
        <div className="mt-4">
          <AccountFiles accountId={account.id} files={files} />
        </div>

        <p className="mt-10 text-xs font-mono uppercase tracking-wide text-gray-400">
          Projects{projectTasks.length > 0 ? ` (${projectTasks.length})` : ''}
        </p>
        {projectsFailed ? (
          <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            Couldn&apos;t load projects right now — try refreshing.
          </p>
        ) : projectTasks.length === 0 ? (
          <p className="mt-4 text-sm text-gray-500">No projects yet for this client.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {projectTasks.map((t) => (
              <Link
                key={t.id}
                href={`/dashboard/projects/${t.id}`}
                className="flex items-center justify-between bg-white p-4 rounded-md border border-[#e7e2d3] hover:bg-gray-50"
              >
                <span className="text-sm font-medium text-gray-900">{t.name}</span>
                <span className="flex items-center gap-3">
                  <StatusPill status={t.statusLabel} color={t.statusColor} />
                  <span className="text-gray-300">›</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
