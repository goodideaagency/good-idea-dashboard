import type { ServiceField } from './service-forms'
import type { FieldSection } from './service-catalog'

export function formatValue(f: ServiceField, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (f.type === 'checkbox') return value ? 'Yes' : 'No'
  if (f.type === 'drop_down' || f.type === 'radio') {
    const opt = f.options.find((o) => o.id === value)
    return opt?.name ?? String(value)
  }
  if (f.type === 'labels' && Array.isArray(value)) {
    if (value.length === 0) return '—'
    return value.map((id) => f.options.find((o) => o.id === id)?.name ?? String(id)).join(', ')
  }
  if (f.type === 'date' && typeof value === 'number') {
    return new Date(value).toLocaleDateString()
  }
  return String(value)
}

export type Answer = { q: string; a: string }

// The answered questions, in the order the form asks them, as shown under "Project details".
// Blank ones are left out, and a run of checkboxes under one heading becomes a single row.
export function answerRows(
  fields: ServiceField[],
  sections: FieldSection[] | undefined,
  customFields: { id: string; value: unknown }[]
): Answer[] {
  const values = new Map(customFields.map((cf) => [cf.id, cf.value]))
  const groups = sections?.length
    ? sections.map((s) => ({
        title: s.title,
        fields: s.fieldIds.map((id) => fields.find((f) => f.id === id)).filter((f): f is ServiceField => f !== undefined),
      }))
    : [{ title: '', fields }]

  return groups.flatMap(({ title, fields: list }) => {
    const rows: Answer[] = []
    for (let i = 0; i < list.length; i++) {
      const f = list[i]
      if (f.type === 'checkbox') {
        let end = i
        while (list[end + 1]?.type === 'checkbox') end++
        const ticked = list.slice(i, end + 1).filter((c) => values.get(c.id))
        if (title && end > i) {
          if (ticked.length > 0) rows.push({ q: title, a: ticked.map((c) => c.name.replace(/ access provided$/, '')).join(', ') })
        } else {
          rows.push(...ticked.map((c) => ({ q: c.name, a: 'Yes' })))
        }
        i = end
        continue
      }
      const a = formatValue(f, values.get(f.id))
      if (a !== '—') rows.push({ q: f.name, a })
    }
    return rows
  })
}
