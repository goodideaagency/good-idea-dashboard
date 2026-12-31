'use server'

// The Services pages' actions: choosing which template a service uses, saving checklists and audits,
// and deleting unused templates. Each checks for a Super Admin and writes as the signed-in person,
// so the database rules (migration 0047) apply too.

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { getTeamContext } from '@/lib/team-auth'
import { forPublishing, type Block } from '@/lib/forms'
import { loadServices, type ListKind } from '@/lib/services-data'
import { cadenceFor, serviceBySlug, type Cadence } from '@/lib/services'

export type Result = { ok: true; id?: string } | { ok: false; error: string }

const DENIED = { ok: false as const, error: 'Only a Super Admin can change services.' }
const FAILED = { ok: false as const, error: 'That did not save. Please try again.' }
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)
const isKind = (v: unknown): v is ListKind => v === 'work' || v === 'audit'

async function superAdmin() {
  const ctx = await getTeamContext()
  return ctx && ctx.role === 'admin' ? ctx : null
}

type Db = Awaited<ReturnType<typeof createClient>>

async function insertForm(db: Db, userId: string, row: { name: string; blocks: Block[]; services: string[]; fromBuiltin: boolean }) {
  const { data, error } = await db
    .from('form_definitions')
    .insert({ name: row.name.slice(0, 200), draft_blocks: row.blocks, draft_services: row.services, from_builtin: row.fromBuiltin, updated_by: userId })
    .select('id')
    .single()
  if (error || !data) {
    console.error('new form:', error?.message)
    return null
  }
  return data.id as string
}

// A built-in form lives in the code. Before a service moves to or from one it is saved and published
// as it stands, so agencies see no change and it stays in the template list.
async function adopt(db: Db, userId: string, form: { name: string; blocks: Block[]; services: string[] }) {
  const id = await insertForm(db, userId, { name: form.name, blocks: forPublishing(form.blocks), services: form.services, fromBuiltin: true })
  if (!id) return null
  const { error } = await db.rpc('team_publish_form', { p_form: id })
  if (error) {
    console.error('adopt form:', error.message)
    await db.from('form_definitions').delete().eq('id', id)
    return null
  }
  return id
}

export type FormChoice = { use: string | null } | 'copy' | 'new'

export async function chooseForm(slug: string, choice: FormChoice): Promise<Result> {
  const ctx = await superAdmin()
  if (!ctx) return DENIED
  const service = serviceBySlug(slug)
  if (!service) return FAILED
  const db = await createClient()

  const data = await loadServices()
  const current = data.forms.find((f) => f.id === data.services.find((s) => s.slug === slug)?.formId)
  if (typeof choice === 'object' && choice.use === (current?.id ?? null)) return { ok: true }
  if (current?.id.startsWith('builtin-') && !(await adopt(db, ctx.userId, current))) return FAILED

  let target: string | null = null
  if (choice === 'new' || choice === 'copy') {
    if (choice === 'copy' && !current) return FAILED
    target = await insertForm(db, ctx.userId, {
      name: choice === 'copy' ? `${current!.name} copy` : 'Untitled',
      blocks: choice === 'copy' ? current!.blocks : [],
      services: [],
      fromBuiltin: false,
    })
    if (!target) return FAILED
  } else if (choice.use?.startsWith('builtin-')) {
    const builtin = data.forms.find((f) => f.id === choice.use)
    target = builtin ? await adopt(db, ctx.userId, builtin) : null
    if (!target) return FAILED
  } else if (choice.use !== null) {
    if (!isUuid(choice.use)) return FAILED
    target = choice.use
  }

  const { error } = await db.rpc('team_set_service_form', { p_services: service.keys, p_form: target })
  if (error) {
    console.error('set service form:', error.message)
    return FAILED
  }
  revalidatePath('/team/services', 'layout')
  return { ok: true }
}

export async function saveList(input: {
  slug: string | null // null saves the template on its own
  kind: ListKind
  templateId: string | null // null makes a new template
  name: string
  items: string[]
  cadence: Cadence | null
  days: number | null
}): Promise<Result> {
  if (!(await superAdmin())) return DENIED
  if (!isKind(input?.kind) || typeof input.name !== 'string' || !Array.isArray(input.items)) return FAILED
  if (input.templateId !== null && !isUuid(input.templateId)) return FAILED
  const name = input.name.trim()
  if (!name) return { ok: false, error: 'Give the template a name first.' }
  if (name.length > 200) return { ok: false, error: 'That name is too long.' }
  const items = input.items.map((i) => String(i).trim()).filter(Boolean)
  if (items.length > 100) return { ok: false, error: 'A checklist can have 100 items at most.' }
  if (items.some((i) => i.length > 500)) return { ok: false, error: 'An item is too long (500 characters at most).' }

  const service = input.slug === null ? null : serviceBySlug(input.slug)
  if (input.slug !== null && !service) return FAILED
  const cadence = service ? cadenceFor(service.monthly, input.kind, input.cadence) : null
  const days = cadence === 'every_n_days' ? Math.floor(Number(input.days)) : null
  if (cadence === 'every_n_days' && !(days! >= 1 && days! <= 365)) return { ok: false, error: 'Enter a number of days from 1 to 365.' }

  const db = await createClient()
  const { data, error } = await db.rpc('team_save_service_work', {
    p_service: service?.slug ?? null,
    p_kind: input.kind,
    p_template: input.templateId,
    p_name: name,
    p_items: items,
    p_cadence: cadence,
    p_interval: days,
  })
  if (error || !data) {
    console.error('save list:', error?.message)
    return FAILED
  }
  revalidatePath('/team/services', 'layout')
  return { ok: true, id: data as string }
}

// "None": the service stops using a checklist or audit. The template itself stays.
export async function clearList(slug: string, kind: ListKind): Promise<Result> {
  if (!(await superAdmin())) return DENIED
  const service = serviceBySlug(slug)
  if (!service || !isKind(kind)) return FAILED
  const db = await createClient()
  const { error } = await db.from('service_work_templates').delete().eq('service_key', service.slug).eq('kind', kind)
  if (error) {
    console.error('clear list:', error.message)
    return FAILED
  }
  revalidatePath('/team/services', 'layout')
  return { ok: true }
}

export async function deleteTemplate(kind: 'form' | ListKind, id: string): Promise<Result> {
  if (!(await superAdmin())) return DENIED
  if (!isUuid(id) || !(kind === 'form' || isKind(kind))) return FAILED
  const inUse = { ok: false as const, error: 'That template is still in use.' }
  const db = await createClient()
  if (kind === 'form') {
    const form = (await loadServices()).forms.find((f) => f.id === id)
    if (!form) return FAILED
    if (form.usedBy.length) return inUse
  }
  const { data, error } = await db.from(kind === 'form' ? 'form_definitions' : 'work_templates').delete().eq('id', id).select('id')
  if (error?.code === '23503') return inUse
  if (error || !data?.length) {
    console.error('delete template:', error?.message)
    return FAILED
  }
  revalidatePath('/team/services', 'layout')
  return { ok: true }
}
