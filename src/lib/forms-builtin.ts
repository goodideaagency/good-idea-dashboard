// The questions built into the code, expressed as builder blocks. Until a service has a published
// form, this is what agencies see, so it has to draw exactly as the platform did before the builder.

import { getServiceFields } from './service-forms'
import { MANAGED_SERVICES, ONE_TIME_SERVICES, PAID_PROJECTS, type ServiceDef } from './service-catalog'
import type { Block, BlockType } from './forms'

const BLOCK_TYPE: Record<string, BlockType> = {
  short_text: 'short',
  text: 'long',
  radio: 'one',
  labels: 'many',
  drop_down: 'drop',
  checkbox: 'check',
  number: 'num',
  email: 'email',
  url: 'link',
  date: 'date',
  attachment: 'file',
}

type BuiltinDef = Pick<ServiceDef, 'fieldIds' | 'sections'> & { optionalFieldIds?: string[] }

export function builtinBlocks(def: BuiltinDef): Block[] {
  const fields = getServiceFields(def.fieldIds)
  const block = (f: (typeof fields)[number]): Block => {
    const t = BLOCK_TYPE[f.type] ?? 'long'
    const optional = t === 'check' || t === 'many' || t === 'file' || def.optionalFieldIds?.includes(f.id)
    return {
      id: f.id,
      t,
      q: f.name,
      req: !optional,
      ...(t === 'one' || t === 'many' || t === 'drop' ? { o: f.options.map((o) => ({ ...o })) } : {}),
    }
  }
  if (!def.sections?.length) return fields.map(block)
  return def.sections.flatMap((s, i) => {
    const inside = s.fieldIds.map((id) => fields.find((f) => f.id === id)).filter((f) => f !== undefined)
    return inside.length ? [{ id: `section-${i + 1}`, t: 'head' as const, q: s.title, req: false }, ...inside.map(block)] : []
  })
}

export type ServiceRef = { key: string; label: string; monthly: boolean }

// Every service a form can be attached to.
export function formServices(): ServiceRef[] {
  const all = [
    ...MANAGED_SERVICES.map((s) => ({ key: s.key, label: s.label, monthly: true })),
    ...ONE_TIME_SERVICES.map((s) => ({ key: s.key, label: s.label, monthly: false })),
    ...PAID_PROJECTS.map((s) => ({ key: s.key, label: `${s.label} (paid)`, monthly: false })),
  ]
  return all.filter((s, i) => all.findIndex((o) => o.key === s.key) === i)
}

export type BuiltinForm = { id: string; name: string; services: string[]; blocks: Block[] }

function nameFor(keys: string[], label: string): string {
  if (keys.some((k) => k.startsWith('wl-ppc'))) return 'PPC onboarding'
  if (keys.includes('wl-meta-ads')) return 'Meta Ads onboarding'
  if (keys.includes('ppc-account-audit')) return 'PPC account audit'
  return label
}

// Services that ask the same questions share one form.
export function builtinForms(): BuiltinForm[] {
  const groups = new Map<string, { keys: string[]; label: string; def: BuiltinDef }>()
  for (const s of [...MANAGED_SERVICES, ...ONE_TIME_SERVICES, ...PAID_PROJECTS]) {
    if (!s.fieldIds.length) continue
    const def = s as BuiltinDef & { key: string; label: string }
    const signature = JSON.stringify([def.fieldIds, def.sections ?? null, def.optionalFieldIds ?? null])
    const group = groups.get(signature)
    if (!group) groups.set(signature, { keys: [s.key], label: s.label, def })
    else if (!group.keys.includes(s.key)) group.keys.push(s.key)
  }
  return [...groups.values()].map((g) => ({
    id: `builtin-${g.keys[0]}`,
    name: nameFor(g.keys, g.label),
    services: g.keys,
    blocks: builtinBlocks(g.def),
  }))
}
