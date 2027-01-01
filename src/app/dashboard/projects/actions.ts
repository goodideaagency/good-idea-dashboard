'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAgencyProject } from '@/lib/projects'
import { sendTeamEmailsSoon } from '@/lib/team-emails'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Reopens a completed project back to "scoping" so the team sees it needs attention again.
//
// An agency login cannot change a project itself (the database refuses; only the team can). This is
// the one change an agency may ask for, so the server does it on their behalf, but only after proving
// from the agency's OWN session that the project is theirs and is really complete.
export async function reopenProject(formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const projectId = String(formData.get('project_id') || '').trim()
  if (!UUID.test(projectId)) redirect('/dashboard/projects')

  // Returns the project only if it belongs to the caller's own agency.
  const project = await getAgencyProject(projectId)
  if (!project) redirect('/dashboard/projects')
  if (!project.statusDone) redirect(`/dashboard/projects/${projectId}`)

  const admin = createAdminClient()
  const { data: scoping } = await admin
    .from('status_definitions')
    .select('id')
    .eq('kind', 'client')
    .eq('key', 'scoping')
    .maybeSingle()
  if (!scoping) {
    redirect(`/dashboard/projects/${projectId}?error=` + encodeURIComponent('Could not reopen this project. Please try again.'))
  }

  const { error } = await admin.from('projects').update({ client_status_id: scoping.id }).eq('id', projectId)
  if (error) {
    redirect(`/dashboard/projects/${projectId}?error=` + encodeURIComponent('Could not reopen this project. Please try again.'))
  }

  // The team's own side goes back to "To Do" if it had been finished, so it shows up as work again.
  const { data: todo } = await admin.from('status_definitions').select('id').eq('kind', 'internal').eq('key', 'to_do').maybeSingle()
  const { data: complete } = await admin.from('status_definitions').select('id').eq('kind', 'internal').eq('key', 'complete').maybeSingle()
  if (todo && complete) {
    await admin
      .from('project_internal')
      .update({ internal_status_id: todo.id })
      .eq('project_id', projectId)
      .eq('internal_status_id', complete.id)
  }

  sendTeamEmailsSoon()
  revalidatePath(`/dashboard/projects/${projectId}`)
  revalidatePath('/dashboard/projects')
  revalidatePath('/dashboard')
  revalidatePath('/team', 'layout')
  redirect(`/dashboard/projects/${projectId}?saved=` + encodeURIComponent('Reopened. The team will see it again.'))
}
