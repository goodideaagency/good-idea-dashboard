'use server'

// The form builder's actions. Each checks for itself that the caller is a Super Admin, and writes as
// the signed-in person so the database's rules apply too.

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getTeamContext } from '@/lib/team-auth'
import { cleanBlocks, publishProblem, forPublishing, type Block } from '@/lib/forms'
import { serviceKeys } from '@/lib/forms-data'

export type SaveResult = { ok: true; id: string } | { ok: false; error: string }

const DENIED = { ok: false as const, error: 'Only a Super Admin can change forms.' }
const FAILED = { ok: false as const, error: 'That did not save. Please try again.' }
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)

async function superAdmin() {
  const ctx = await getTeamContext()
  return ctx && ctx.role === 'admin' ? ctx : null
}

export async function saveForm(input: {
  id: string | null
  fromBuiltin: boolean
  name: string
  blocks: Block[]
  services: string[]
}): Promise<SaveResult> {
  const ctx = await superAdmin()
  if (!ctx) return DENIED
  const blocks = cleanBlocks(input?.blocks)
  if (!blocks || typeof input.name !== 'string' || !Array.isArray(input.services)) return FAILED
  const known = serviceKeys()
  // Which services use a form is chosen on the service's page, so editing a form never moves them.
  const services = [...new Set(input.services.filter((k) => known.has(k)))]
  const row = {
    name: input.name.slice(0, 200),
    draft_blocks: blocks,
    has_changes: true,
    updated_at: new Date().toISOString(),
    updated_by: ctx.userId,
  }
  const supabase = await createClient()
  const query = isUuid(input.id)
    ? supabase.from('form_definitions').update(row).eq('id', input.id)
    : supabase.from('form_definitions').insert({ ...row, draft_services: services, from_builtin: input.fromBuiltin === true })
  const { data, error } = await query.select('id').single()
  if (error || !data) {
    console.error('save form:', error?.message)
    return FAILED
  }
  return { ok: true, id: data.id as string }
}

export async function publishForm(id: string): Promise<SaveResult> {
  if (!(await superAdmin())) return DENIED
  if (!isUuid(id)) return FAILED
  const supabase = await createClient()
  const { data } = await supabase.from('form_definitions').select('name, draft_blocks').eq('id', id).maybeSingle()
  const blocks = cleanBlocks(data?.draft_blocks)
  if (!data || !blocks) return FAILED
  const problem = publishProblem(data.name as string, blocks)
  if (problem) return { ok: false, error: problem }
  // Blank options, headings and text are dropped from what goes live.
  const { error: tidyError } = await supabase.from('form_definitions').update({ draft_blocks: forPublishing(blocks) }).eq('id', id)
  if (tidyError) return FAILED
  const { error } = await supabase.rpc('team_publish_form', { p_form: id })
  if (error) {
    console.error('publish form:', error.message)
    return FAILED
  }
  revalidatePath('/team/services', 'layout')
  return { ok: true, id }
}
