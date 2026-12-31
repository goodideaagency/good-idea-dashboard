// The services the team sets up (form, checklist, monthly audit). Pure helpers, no database.

import { formServices } from './forms-builtin'

export type ServiceEntry = {
  slug: string // used in the address, and the key checklists are filed under
  label: string
  monthly: boolean
  keys: string[] // every price version that shares this setup
}

// Mirrors public.template_key() in the database: every White Label PPC price version is one service.
export function templateKey(key: string): string {
  return key === 'wl-ppc' || key.startsWith('wl-ppc-') || key === 'white_label_ppc' ? 'wl-ppc' : key
}

// Monthly services in catalogue order, then one-time services by name.
export function serviceEntries(): ServiceEntry[] {
  const entries = new Map<string, ServiceEntry>()
  for (const s of formServices()) {
    const slug = templateKey(s.key)
    const found = entries.get(slug)
    if (found) found.keys.push(s.key)
    else entries.set(slug, { slug, label: s.label, monthly: s.monthly, keys: [s.key] })
  }
  const all = [...entries.values()]
  return [...all.filter((s) => s.monthly), ...all.filter((s) => !s.monthly).sort((a, b) => a.label.localeCompare(b.label))]
}

export const serviceBySlug = (slug: unknown) => serviceEntries().find((s) => s.slug === slug) ?? null

export type FormUse = { id: string; services: string[] }

// Which form a service shows in the editor. `links` is what agencies get today (null = asks nothing);
// a saved form's own list wins, so a draft that has been chosen but not published shows as chosen.
export function formFor(keys: string[], forms: FormUse[], links: Map<string, string | null>): string | null {
  const has = (f: FormUse) => keys.some((k) => f.services.includes(k))
  const saved = forms.find((f) => !f.id.startsWith('builtin-') && has(f))
  if (saved) return saved.id
  if (keys.some((k) => links.get(k) === null)) return null
  return forms.find((f) => f.id.startsWith('builtin-') && has(f))?.id ?? links.get(keys[0]) ?? null
}

export type Cadence = 'weekly' | 'monthly' | 'every_n_days' | 'once'

// What a list saved for a service repeats on. One-time checklists never repeat.
export function cadenceFor(monthly: boolean, kind: 'work' | 'audit', current: Cadence | null): Cadence {
  if (kind === 'work' && !monthly) return 'once'
  if (current && current !== 'once') return current
  return kind === 'audit' ? 'monthly' : 'weekly'
}
