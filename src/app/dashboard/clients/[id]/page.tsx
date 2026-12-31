import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { StatusPill } from '@/components/status-pill'
import { LogoUploader } from '@/components/logo-uploader'
import { AccountFiles } from '@/components/account-files'
import { ProfileSection } from '@/components/account-section'
import '@/components/account-profile.css'
import { shortDate, dayKey } from '@/components/pp/format'
import { initialsOf } from '@/components/team-ui'
import { SubmitButton } from '@/components/submit-button'
import { listProjectTasksForAgency } from '@/lib/projects'
import type { AccountFileRow } from '@/components/account-files'
import { updateClientProfile, setAccountArchived } from '../actions'
import { PageFrame } from '@/components/page-frame'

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
    date: shortDate(dayKey(f.uploaded_at as string)),
    mine: f.uploaded_by === user.id,
  }))

  const initials = initialsOf(account.name.split(/\s+/).slice(0, 2).join(' '))

  const panel = (
    <>
      <div className="ap-panel-head">Profile</div>
      <div className="ap-panel-body">
        <LogoUploader accountId={account.id} currentUrl={account.logo_url} initials={initials} />
        <form action={updateClientProfile}>
          <input type="hidden" name="account_id" value={account.id} />
          <label className="ap-f">
            <span>Account name</span>
            <input name="name" type="text" required defaultValue={account.name} />
          </label>
          <label className="ap-f">
            <span>Website</span>
            <input name="website" type="text" defaultValue={account.website ?? ''} />
          </label>
          <div className="ap-save">
            <SubmitButton pendingText="Saving…">Save profile</SubmitButton>
          </div>
        </form>
      </div>
      <div className="ap-panel-foot">
        <form action={setAccountArchived}>
          <input type="hidden" name="account_id" value={account.id} />
          <input type="hidden" name="archived" value={account.archived ? 'false' : 'true'} />
          <SubmitButton pendingText="Working…" className="ap-quiet">
            {account.archived ? 'Restore account' : 'Archive account'}
          </SubmitButton>
        </form>
      </div>
    </>
  )

  return (
    <PageFrame
      title={
        <span className="ap-title">
          {account.logo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={account.logo_url} alt="" className="ap-logo" />
          ) : (
            <span className="ap-logo" aria-hidden>
              {initials}
            </span>
          )}
          <span>{account.name}</span>
        </span>
      }
      crumbs={[{ label: 'My Accounts', href: '/dashboard/clients' }]}
      fields={account.archived ? [{ label: 'Status', value: 'Archived' }] : []}
      side={panel}
    >
      {error && <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <AccountFiles accountId={account.id} files={files} />

      <ProfileSection title="Projects" count={projectsFailed ? undefined : projectTasks.length}>
        {projectsFailed ? (
          <p className="ap-err">Couldn&apos;t load projects right now — try refreshing.</p>
        ) : projectTasks.length === 0 ? (
          <p className="ap-empty">No projects yet for this account.</p>
        ) : (
          <table className="ap-table">
            <colgroup>
              <col />
              <col className="ap-w-status" />
              <col className="ap-w-due" />
            </colgroup>
            <thead>
              <tr>
                <th>Project</th>
                <th>Status</th>
                <th className="ap-w-due">Due</th>
              </tr>
            </thead>
            <tbody>
              {projectTasks.map((t) => (
                <tr key={t.id} className="ap-go">
                  <td>
                    <Link href={`/dashboard/projects/${t.id}`}>{t.name}</Link>
                  </td>
                  <td>
                    <StatusPill status={t.statusLabel} color={t.statusColor} />
                  </td>
                  <td className="ap-mu ap-w-due">{t.dueDate ? shortDate(t.dueDate.slice(0, 10)) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </ProfileSection>
    </PageFrame>
  )
}
