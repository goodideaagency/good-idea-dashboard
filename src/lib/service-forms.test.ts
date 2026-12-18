import { describe, expect, it } from 'vitest'
import { MANAGED_SERVICES, ONE_TIME_SERVICES } from './service-catalog'
import { getServiceFields } from './service-forms'
import { formatIntakeSummary, formatValue } from './intake-summary'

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

  it('writes a readable summary with the option names, not their ids', () => {
    const audit = ONE_TIME_SERVICES.find((s) => s.key === 'ppc-account-audit')!
    const fields = getServiceFields(audit.fieldIds)
    const spend = fields.find((f) => f.name === 'Monthly Google Ads Spend')!
    const outsourcing = fields.find((f) => f.name === 'Currently Outsourcing PPC?')!
    const text = formatIntakeSummary(fields, audit.sections, [
      { id: spend.id, value: spend.options[1].id },
      { id: outsourcing.id, value: [outsourcing.options[0].id, outsourcing.options[2].id] },
    ])
    expect(text).toContain('## About Your Agency')
    expect(text).toContain('**Monthly Google Ads Spend:** $1,000 - $5,000')
    expect(text).toContain('**Currently Outsourcing PPC?:** Yes, a freelancer, No, handled in-house')
    expect(formatValue(spend, undefined)).toBe('—')
  })
})
