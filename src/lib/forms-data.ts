import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { cleanBlocks, type Block } from './forms'
import { builtinBlocks, builtinForms, formServices } from './forms-builtin'

type BuiltinDef = Parameters<typeof builtinBlocks>[0] & { key: string }

// The form an agency sees for a service: the published one, or the questions built into the code.
// Read with the server key because agencies have no access to the form tables.
export async function getClientForm(def: BuiltinDef): Promise<Block[]> {
  try {
    const admin = createAdminClient()
    const { data: link, error } = await admin
      .from('form_services')
      .select('form_id, form_definitions(published_version)')
      .eq('service_key', def.key)
      .maybeSingle<{ form_id: string | null; form_definitions: { published_version: number | null } | null }>()
    if (error) console.error('form_services:', error.message)
    // A row with no form: this service has been set to ask nothing.
    if (link && link.form_id === null) return []
    const version = link?.form_definitions?.published_version
    if (link?.form_id && version) {
      const { data } = await admin
        .from('form_versions')
        .select('blocks')
        .eq('form_id', link.form_id)
        .eq('version', version)
        .maybeSingle<{ blocks: unknown }>()
      const blocks = cleanBlocks(data?.blocks)
      if (blocks) return blocks
    }
  } catch (error) {
    console.error('published form:', error)
  }
  return builtinBlocks(def)
}

export type FormState = 'live' | 'changed' | 'draft'
export type FormSummary = {
  id: string
  name: string
  services: string[]
  blocks: Block[]
  state: FormState
  updatedAt: string | null
}

type Row = {
  id: string
  name: string
  draft_blocks: unknown
  draft_services: string[]
  published_version: number | null
  has_changes: boolean
  from_builtin: boolean
  updated_at: string
}
const COLUMNS = 'id, name, draft_blocks, draft_services, published_version, has_changes, from_builtin, updated_at'

const toSummary = (r: Row): FormSummary => ({
  id: r.id,
  name: r.name,
  services: r.draft_services,
  blocks: cleanBlocks(r.draft_blocks) ?? [],
  state: !r.has_changes ? 'live' : r.published_version || r.from_builtin ? 'changed' : 'draft',
  updatedAt: r.updated_at,
})

// The builder's list: saved forms, plus the built-in questions nobody has taken over yet.
// Read as the signed-in person, so only a Super Admin gets anything.
export async function listForms(): Promise<FormSummary[]> {
  const supabase = await createClient()
  const [{ data: rows, error }, { data: links, error: linkError }] = await Promise.all([
    supabase.from('form_definitions').select(COLUMNS).order('created_at'),
    supabase.from('form_services').select('service_key'),
  ])
  if (error || linkError) throw new Error(`Could not load forms: ${(error ?? linkError)?.message}`)
  const saved = ((rows ?? []) as Row[]).map(toSummary)
  const taken = new Set([...saved.flatMap((f) => f.services), ...(links ?? []).map((l) => l.service_key as string)])
  const builtin = builtinForms()
    .map((f) => ({ ...f, services: f.services.filter((k) => !taken.has(k)), state: 'live' as const, updatedAt: null }))
    .filter((f) => f.services.length > 0)
  return [...builtin, ...saved]
}

export async function getFormForEdit(id: string): Promise<FormSummary | null> {
  if (id === 'new') return { id: 'new', name: '', services: [], blocks: [], state: 'draft', updatedAt: null }
  if (id.startsWith('builtin-')) return (await listForms()).find((f) => f.id === id) ?? null
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const supabase = await createClient()
  const { data } = await supabase.from('form_definitions').select(COLUMNS).eq('id', id).maybeSingle()
  return data ? toSummary(data as Row) : null
}

export const serviceKeys = () => new Set(formServices().map((s) => s.key))
