import { describe, expect, it } from 'vitest'
import { cleanBlocks, forPublishing, publishProblem, questionCount, toIntake, toPages, type Block } from './forms'
import { builtinBlocks, builtinForms, formServices } from './forms-builtin'
import { getServiceFields } from './service-forms'
import { MANAGED_SERVICES, ONE_TIME_SERVICES, PAID_PROJECTS } from './service-catalog'
import { formatIntakeSummary } from './intake-summary'
import { collectAnswers, formFiles } from './project-intake'

const q = (id: string, t: Block['t'], text = 'Q', extra: Partial<Block> = {}): Block => ({ id, t, q: text, req: false, ...extra })

describe('built-in forms', () => {
  const withQuestions = [...MANAGED_SERVICES, ...ONE_TIME_SERVICES, ...PAID_PROJECTS].filter((s) => s.fieldIds.length)

  it('ask the same questions, in the same order, as the code did before the builder', () => {
    for (const s of withQuestions) {
      const fields = getServiceFields(s.fieldIds)
      const { fields: built } = toIntake(builtinBlocks(s))
      expect(built.map((f) => f.id)).toEqual(fields.map((f) => f.id))
      expect(built.map((f) => f.name)).toEqual(fields.map((f) => f.name))
      expect(built.map((f) => f.options)).toEqual(fields.map((f) => f.options))
    }
  })

  it('write the same answer summary as before', () => {
    for (const s of withQuestions) {
      const fields = getServiceFields(s.fieldIds)
      const built = toIntake(builtinBlocks(s))
      const answers = fields.map((f) => ({ id: f.id, value: f.type === 'checkbox' ? true : (f.options[0]?.id ?? 'x') }))
      const asArrays = answers.map((a, i) => (fields[i].type === 'labels' ? { ...a, value: [a.value as string] } : a))
      expect(formatIntakeSummary(built.fields, built.sections, asArrays)).toBe(formatIntakeSummary(fields, s.sections, asArrays))
    }
  })

  it('keep the same questions required', () => {
    for (const s of withQuestions) {
      const optional = (s as { optionalFieldIds?: string[] }).optionalFieldIds ?? []
      for (const b of builtinBlocks(s).filter((x) => x.t !== 'head')) {
        expect(b.req).toBe(!['check', 'many', 'file'].includes(b.t) && !optional.includes(b.id))
      }
    }
  })

  it('cover every service that has questions, once, and can all be published', () => {
    const forms = builtinForms()
    const keys = forms.flatMap((f) => f.services)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(keys)).toEqual(new Set(withQuestions.map((s) => s.key)))
    for (const f of forms) {
      expect(cleanBlocks(f.blocks)).toEqual(f.blocks)
      expect(publishProblem(f.name, f.blocks)).toBeNull()
    }
    expect(formServices().length).toBeGreaterThanOrEqual(keys.length)
  })
})

describe('cleanBlocks', () => {
  it('rejects what is not a form', () => {
    expect(cleanBlocks('x')).toBeNull()
    expect(cleanBlocks([{ id: 'a', t: 'script', q: '' }])).toBeNull()
    expect(cleanBlocks([q('a', 'short'), q('a', 'long')])).toBeNull()
    expect(cleanBlocks([q('a b', 'short')])).toBeNull()
    expect(cleanBlocks([{ id: 'a', t: 'one', q: 'x' }])).toBeNull()
    expect(cleanBlocks(Array.from({ length: 201 }, (_, i) => q(`q${i}`, 'short')))).toBeNull()
  })

  it('drops anything extra, including "required" on a heading', () => {
    expect(cleanBlocks([{ id: 'h', t: 'head', q: 'Hi', req: true, extra: 1 }])).toEqual([{ id: 'h', t: 'head', q: 'Hi', req: false }])
  })
})

describe('publishing', () => {
  it('says why a form is not ready', () => {
    expect(publishProblem('', [q('a', 'short')])).toMatch(/title/)
    expect(publishProblem('F', [q('h', 'head')])).toMatch(/at least one question/)
    expect(publishProblem('F', [q('a', 'short', '  ')])).toMatch(/needs a name/)
    expect(publishProblem('F', [q('a', 'drop', 'Pick', { o: [{ id: 'o', name: '' }] })])).toMatch(/option/)
    expect(publishProblem('F', [q('a', 'short')])).toBeNull()
  })

  it('drops blank options, headings and text', () => {
    const out = forPublishing([q('h', 'head', ' '), q('t', 'text', ''), q('a', 'many', 'Pick', { o: [{ id: '1', name: 'Yes' }, { id: '2', name: ' ' }] })])
    expect(out).toHaveLength(1)
    expect(out[0].o).toEqual([{ id: '1', name: 'Yes' }])
    expect(questionCount(out)).toBe(1)
  })
})

describe('pages', () => {
  it('turns each new page into a step and each heading into a group', () => {
    const blocks = [q('p1', 'page', 'One'), q('a', 'short'), q('h', 'head', 'More'), q('b', 'short'), q('p2', 'page', 'Two'), q('c', 'short'), q('p3', 'page', 'Empty')]
    expect(toPages(blocks).map((p) => [p.title, p.groups.map((g) => [g.title, g.items.map((i) => i.id)])])).toEqual([
      ['One', [['', ['a']], ['More', ['b']]]],
      ['Two', [['', ['c']]]],
    ])
    expect(toIntake(blocks).sections?.map((s) => s.title)).toEqual(['One', 'More', 'Two'])
  })

  it('has no sections for a plain list', () => {
    expect(toIntake([q('a', 'short')]).sections).toBeUndefined()
  })
})

describe('answers', () => {
  it('records uploads by name and hands the files on', () => {
    const { fields } = toIntake([q('n', 'short'), q('f', 'file'), q('r', 'one', 'R', { o: [{ id: 'y', name: 'Yes' }] })])
    const form = new FormData()
    form.set('field_n', 'Hello')
    form.set('field_f', new File(['abc'], 'brief.pdf', { type: 'application/pdf' }))
    form.set('field_r', 'y')
    const answers = collectAnswers(form, fields)
    expect(answers).toEqual([{ id: 'n', value: 'Hello' }, { id: 'f', value: 'brief.pdf' }, { id: 'r', value: 'y' }])
    expect(formFiles(form, fields).map((f) => f.name)).toEqual(['brief.pdf'])
    expect(formatIntakeSummary(fields, undefined, answers)).toContain('**R:** Yes')
  })
})
