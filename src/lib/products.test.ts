import { describe, expect, it } from 'vitest'
import { groupProducts, isCredits, isProductId, isRedirect, priceLabel, splitNames, type ProductCardData } from './products'

const card = (name: string, over: Partial<ProductCardData> = {}, cents = 1000): ProductCardData => ({
  id: `prod_${name}`,
  name,
  prices: [{ id: `price_${name}`, cents, currency: 'USD', interval: null }],
  visibleToAll: false,
  agencies: [],
  onboardingUrl: '',
  creditsPerCycle: '',
  creditAmount: '',
  ...over,
})

describe('groupProducts', () => {
  it('splits shown from hidden, and projects from top-ups', () => {
    const g = groupProducts(
      [card('b', { visibleToAll: true }), card('a', { agencies: ['Digitac'] }), card('c')],
      [card('big', {}, 9000), card('small', {}, 100), card('setup')],
      new Set(['price_setup'])
    )
    expect(g.active.map((p) => p.name)).toEqual(['a', 'b'])
    expect(g.inactive.map((p) => p.name)).toEqual(['c'])
    expect(g.oneOff.map((p) => p.name)).toEqual(['setup'])
    expect(g.topups.map((p) => p.name)).toEqual(['small', 'big'])
  })
})

describe('labels and checks', () => {
  it('writes prices', () => {
    expect(priceLabel([{ id: 'x', cents: 40000, currency: 'USD', interval: 'month' }])).toBe('$400/month')
    expect(priceLabel([{ id: 'x', cents: 9950, currency: 'USD', interval: null }])).toBe('$99.50')
  })
  it('accepts only what can be saved', () => {
    expect(splitNames(' A, B ,')).toEqual(['A', 'B'])
    expect(isProductId('prod_Abc123')).toBe(true)
    expect(isProductId('price_1')).toBe(false)
    expect([isCredits(''), isCredits('10'), isCredits('-1'), isCredits('1.5')]).toEqual([true, true, false, false])
    expect([isRedirect(''), isRedirect('https://itsgoodidea.com/x'), isRedirect('javascript:alert(1)'), isRedirect('nope')]).toEqual([true, true, false, false])
  })
})
