'use server'

// Archiving is only a visibility flag: nothing in Stripe or anyone's login is touched.
// These check for a Super Admin of the team workspace, so they do not depend on the old admin area.

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTeamContext } from '@/lib/team-auth'

async function setArchived(table: 'agencies' | 'accounts', id: string, archived: boolean) {
  const ctx = await getTeamContext()
  if (!ctx || ctx.role !== 'admin') redirect('/team')
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error('That is not a valid record.')

  const { data, error } = await createAdminClient().from(table).update({ archived }).eq('id', id).select('id')
  if (error || !data?.length) throw new Error(`Could not ${archived ? 'archive' : 'unarchive'}: ${error?.message ?? 'not found'}`)

  // The side menu, the agency's own screens and the old admin lists all read this flag.
  revalidatePath('/team', 'layout')
  revalidatePath('/dashboard', 'layout')
  revalidatePath('/admin', 'layout')
}

export async function archiveAgency(formData: FormData) {
  await setArchived('agencies', String(formData.get('agency_id') ?? ''), true)
  redirect('/team/archived')
}

export async function unarchive(kind: 'agency' | 'account', id: string) {
  await setArchived(kind === 'agency' ? 'agencies' : 'accounts', id, false)
}
