// Forms as the builder stores them: a flat list of blocks. Safe to import from the browser.

import type { ServiceField } from './service-forms'
import type { FieldSection } from './service-catalog'

export const QUESTION_TYPES = ['short', 'long', 'one', 'many', 'drop', 'check', 'num', 'email', 'link', 'date', 'file'] as const
export const LAYOUT_TYPES = ['head', 'text', 'page'] as const
export type BlockType = (typeof QUESTION_TYPES)[number] | (typeof LAYOUT_TYPES)[number]
export type BlockOption = { id: string; name: string }
export type Block = { id: string; t: BlockType; q: string; o?: BlockOption[]; req: boolean }

export const isQuestion = (t: string): boolean => (QUESTION_TYPES as readonly string[]).includes(t)
export const isChoice = (t: string): boolean => t === 'one' || t === 'many' || t === 'drop'
export const questionCount = (blocks: Block[]) => blocks.filter((b) => isQuestion(b.t)).length

export const MAX_BLOCKS = 200
export const MAX_FILE_BYTES = 4 * 1024 * 1024

const ID = /^[A-Za-z0-9_-]{1,80}$/

// Takes whatever the browser sent and returns clean blocks, or null if it is not a form.
export function cleanBlocks(input: unknown): Block[] | null {
  if (!Array.isArray(input) || input.length > MAX_BLOCKS) return null
  const seen = new Set<string>()
  const out: Block[] = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return null
    const { id, t, q, o, req } = raw as Record<string, unknown>
    if (typeof id !== 'string' || !ID.test(id) || seen.has(id)) return null
    if (typeof t !== 'string' || (!isQuestion(t) && !(LAYOUT_TYPES as readonly string[]).includes(t))) return null
    if (typeof q !== 'string') return null
    seen.add(id)
    const block: Block = { id, t: t as BlockType, q: q.slice(0, t === 'text' ? 4000 : 1000), req: isQuestion(t) && req === true }
    if (isChoice(t)) {
      if (!Array.isArray(o) || o.length > 100) return null
      const options: BlockOption[] = []
      for (const item of o) {
        const { id: oid, name } = (item ?? {}) as Record<string, unknown>
        if (typeof oid !== 'string' || !ID.test(oid) || typeof name !== 'string') return null
        if (options.some((x) => x.id === oid)) return null
        options.push({ id: oid, name: name.slice(0, 300) })
      }
      block.o = options
    }
    out.push(block)
  }
  return out
}

// What goes live: blank options, headings and text are dropped.
export function forPublishing(blocks: Block[]): Block[] {
  return blocks
    .map((b) => (b.o ? { ...b, o: b.o.filter((x) => x.name.trim()) } : b))
    .filter((b) => (b.t === 'head' || b.t === 'text' ? b.q.trim() : true))
}

// Why a form cannot be published yet, in words for the person editing it. null when it can.
export function publishProblem(name: string, blocks: Block[]): string | null {
  const live = forPublishing(blocks)
  if (!name.trim()) return 'Give the form a title first.'
  if (questionCount(live) === 0) return 'Add at least one question first.'
  if (live.some((b) => isQuestion(b.t) && !b.q.trim())) return 'Every question needs a name.'
  const empty = live.find((b) => isChoice(b.t) && !b.o?.length)
  if (empty) return `"${empty.q}" needs at least one option.`
  return null
}

const FIELD_TYPE: Record<string, string> = {
  short: 'short_text',
  long: 'text',
  one: 'radio',
  many: 'labels',
  drop: 'drop_down',
  check: 'checkbox',
  num: 'number',
  email: 'email',
  link: 'url',
  date: 'date',
  file: 'attachment',
}

export function fieldType(t: string): string {
  return FIELD_TYPE[t] ?? 'text'
}

export type FormGroup = { title: string; items: Block[] }
export type FormPage = { title: string; groups: FormGroup[] }

// Splits a form into the steps an agency sees, and each step into titled groups.
export function toPages(blocks: Block[]): FormPage[] {
  const pages: FormPage[] = []
  let page: FormPage | null = null
  let group: FormGroup | null = null
  for (const b of blocks) {
    if (b.t === 'page') {
      page = { title: b.q, groups: [] }
      pages.push(page)
      group = null
      continue
    }
    if (!page) {
      page = { title: '', groups: [] }
      pages.push(page)
    }
    if (b.t === 'head') {
      group = { title: b.q, items: [] }
      page.groups.push(group)
      continue
    }
    if (!group) {
      group = { title: '', items: [] }
      page.groups.push(group)
    }
    group.items.push(b)
  }
  return pages.filter((p) => p.groups.some((g) => g.items.length > 0))
}

// The same form in the shape the answer summaries use.
export function toIntake(blocks: Block[]): { fields: ServiceField[]; sections: FieldSection[] | undefined } {
  const fields: ServiceField[] = blocks
    .filter((b) => isQuestion(b.t))
    .map((b) => ({ id: b.id, name: b.q, type: fieldType(b.t), options: b.o ?? [] }))
  if (!blocks.some((b) => b.t === 'head' || b.t === 'page')) return { fields, sections: undefined }
  const sections = toPages(blocks).flatMap((p) =>
    p.groups.map((g) => ({
      title: g.title || p.title,
      fieldIds: g.items.filter((b) => isQuestion(b.t)).map((b) => b.id),
    }))
  )
  return { fields, sections }
}
