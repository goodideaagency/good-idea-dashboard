import { createClient } from '@/lib/supabase/server'
import { listForms, type FormSummary } from './forms-data'
import { formFor, serviceEntries, type Cadence, type ServiceEntry } from './services'

export type ListKind = 'work' | 'audit'
export type ListTemplate = { id: string; kind: ListKind; name: string; items: string[]; usedBy: string[] }
export type FormTemplate = FormSummary & { usedBy: string[] }
export type ServiceSetup = ServiceEntry & {
  formId: string | null
  work: { templateId: string; cadence: Cadence; days: number | null } | null
  audit: { templateId: string; cadence: Cadence; days: number | null } | null
}
export type ServicesData = { services: ServiceSetup[]; forms: FormTemplate[]; lists: ListTemplate[] }

// Everything the Services pages show. Read as the signed-in person, so the database rules apply.
export async function loadServices(): Promise<ServicesData> {
  const supabase = await createClient()
  const [forms, links, rows, templates, items] = await Promise.all([
    listForms(),
    supabase.from('form_services').select('service_key, form_id'),
    supabase.from('service_work_templates').select('service_key, kind, cadence_kind, interval_days, template_id'),
    supabase.from('work_templates').select('id, kind, name').order('created_at'),
    supabase.from('work_template_items').select('template_id, position, body').order('position'),
  ])
  const error = links.error ?? rows.error ?? templates.error ?? items.error
  if (error) throw new Error(`Could not load the services: ${error.message}`)

  const link = new Map((links.data ?? []).map((l) => [l.service_key as string, l.form_id as string | null]))
  const uses = (rows.data ?? []) as { service_key: string; kind: ListKind; cadence_kind: Cadence; interval_days: number | null; template_id: string }[]
  const entries = serviceEntries()
  const label = (key: string) => entries.find((s) => s.slug === key)?.label ?? key

  const use = (slug: string, kind: ListKind) => {
    const r = uses.find((x) => x.service_key === slug && x.kind === kind)
    return r ? { templateId: r.template_id, cadence: r.cadence_kind, days: r.interval_days } : null
  }

  return {
    services: entries.map((s) => ({ ...s, formId: formFor(s.keys, forms, link), work: use(s.slug, 'work'), audit: use(s.slug, 'audit') })),
    // A form is in use if a service has chosen it, or agencies are still being shown it.
    forms: forms.map((f) => ({
      ...f,
      usedBy: entries.filter((s) => s.keys.some((k) => f.services.includes(k) || link.get(k) === f.id)).map((s) => s.label),
    })),
    lists: ((templates.data ?? []) as { id: string; kind: ListKind; name: string }[]).map((t) => ({
      ...t,
      items: (items.data ?? []).filter((i) => i.template_id === t.id).map((i) => i.body as string),
      usedBy: uses.filter((u) => u.template_id === t.id).map((u) => label(u.service_key)),
    })),
  }
}
