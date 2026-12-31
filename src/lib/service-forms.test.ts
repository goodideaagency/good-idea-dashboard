import { describe, expect, it } from 'vitest'
import { MANAGED_SERVICES, ONE_TIME_SERVICES } from './service-catalog'
import { getServiceFields } from './service-forms'
import { answerRows, formatValue } from './intake-summary'
import type { ServiceField } from './service-forms'

const ALL = [...ONE_TIME_SERVICES, ...MANAGED_SERVICES]

describe('service intake questions live in our own code', () => {
  it('every question a service lists has a question to show', () => {
    for (const s of ALL) {
      const found = getServiceFields(s.fieldIds).map((f) => f.id)
      expect(found, s.key).toEqual(s.fieldIds)
    }
  })

  it('every question in a section is also one of the service\'s questions', () => {
    for (const s of ALL) {
      for (const sec of s.sections ?? []) {
        for (const id of sec.fieldIds) expect(s.fieldIds, `${s.key} / ${sec.title}`).toContain(id)
      }
    }
  })

  it('pick-one and pick-several questions all have options, and other kinds have none', () => {
    for (const s of ALL) {
      for (const f of getServiceFields(s.fieldIds)) {
        if (f.type === 'drop_down' || f.type === 'labels') expect(f.options.length, f.name).toBeGreaterThan(0)
        else expect(f.options, f.name).toEqual([])
      }
    }
  })

  it('only uses question kinds the form knows how to draw', () => {
    const known = new Set(['text', 'short_text', 'email', 'number', 'date', 'checkbox', 'drop_down', 'labels', 'url', 'attachment'])
    for (const s of ALL) for (const f of getServiceFields(s.fieldIds)) expect(known.has(f.type), f.name).toBe(true)
  })

  it('a service without dedicated questions has none, and the optional ones are real questions', () => {
    for (const s of ONE_TIME_SERVICES) {
      for (const id of s.optionalFieldIds ?? []) expect(s.fieldIds, s.key).toContain(id)
    }
    expect(getServiceFields([])).toEqual([])
  })

  it('lists the answered questions with option names, not their ids', () => {
    const audit = ONE_TIME_SERVICES.find((s) => s.key === 'ppc-account-audit')!
    const fields = getServiceFields(audit.fieldIds)
    const spend = fields.find((f) => f.name === 'Monthly Google Ads Spend')!
    const outsourcing = fields.find((f) => f.name === 'Currently Outsourcing PPC?')!
    const rows = answerRows(fields, audit.sections, [
      { id: spend.id, value: spend.options[1].id },
      { id: outsourcing.id, value: [outsourcing.options[0].id, outsourcing.options[2].id] },
    ])
    expect(rows).toEqual([
      { q: 'Monthly Google Ads Spend', a: '$1,000 - $5,000' },
      { q: 'Currently Outsourcing PPC?', a: 'Yes, a freelancer, No, handled in-house' },
    ])
    expect(formatValue(spend, undefined)).toBe('—')
  })
})

describe('checkboxes in the answers', () => {
  const box = (id: string): ServiceField => ({ id, name: id, type: 'checkbox', options: [] })
  const fields = [box('Google Ads'), box('Analytics'), box('Facebook')]

  it('become one row under their heading, naming only the ticked ones', () => {
    const sections = [{ title: 'Access Checklist', fieldIds: fields.map((f) => f.id) }]
    expect(answerRows(fields, sections, [{ id: 'Google Ads', value: true }, { id: 'Facebook', value: true }])).toEqual([
      { q: 'Access Checklist', a: 'Google Ads, Facebook' },
    ])
    expect(answerRows(fields, sections, [])).toEqual([])
  })

  it('stay as their own rows without a heading', () => {
    expect(answerRows(fields, undefined, [{ id: 'Analytics', value: true }])).toEqual([{ q: 'Analytics', a: 'Yes' }])
  })
})
