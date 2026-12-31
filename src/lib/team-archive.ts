import { createAdminClient } from '@/lib/supabase/admin'
import type { ArchivedIds } from '@/lib/team-scope'

// Which agencies and accounts are archived. Read with the service key because someone assigned to
// single projects cannot see the agency record itself. Server only, and used only to leave things
// out of what the person can already see.
export async function listArchivedIds(): Promise<ArchivedIds> {
  const admin = createAdminClient()
  const [agencies, accounts] = await Promise.all([
    admin.from('agencies').select('id').eq('archived', true),
    admin.from('accounts').select('id').eq('archived', true),
  ])
  const failed = agencies.error ?? accounts.error
  if (failed) throw new Error(`Could not load the archive: ${failed.message}`)
  return {
    agencies: new Set(agencies.data!.map((a) => a.id as string)),
    accounts: new Set(accounts.data!.map((a) => a.id as string)),
  }
}
