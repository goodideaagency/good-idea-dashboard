// The team Products page: grouping Stripe prices into cards, and checking what is saved back.
// Pure (no Stripe or database imports), so the browser and the tests can use it.

export type ProductPrice = { id: string; cents: number; currency: string; interval: string | null }
export type ProductCardData = {
  id: string
  name: string
  prices: ProductPrice[]
  visibleToAll: boolean
  agencies: string[] // the "only these agencies" list, as saved
  onboardingUrl: string
  creditsPerCycle: string
  creditAmount: string
}
export type ProductGroups = { active: ProductCardData[]; inactive: ProductCardData[]; oneOff: ProductCardData[]; topups: ProductCardData[] }

export const splitNames = (list: string) => list.split(',').map((s) => s.trim()).filter(Boolean)

// Shown to someone: everyone, or a named list of agencies.
export const isShown = (p: Pick<ProductCardData, 'visibleToAll' | 'agencies'>) => p.visibleToAll || p.agencies.length > 0

export function groupProducts(recurring: ProductCardData[], oneTime: ProductCardData[], projectPriceIds: Set<string>): ProductGroups {
  const byName = [...recurring].sort((a, b) => a.name.localeCompare(b.name))
  // A one-time price the code knows as a project is sold as a project, not as a credit top-up.
  const isProject = (p: ProductCardData) => p.prices.some((x) => projectPriceIds.has(x.id))
  return {
    active: byName.filter(isShown),
    inactive: byName.filter((p) => !isShown(p)),
    oneOff: oneTime.filter(isProject),
    topups: oneTime.filter((p) => !isProject(p)).sort((a, b) => (a.prices[0]?.cents ?? 0) - (b.prices[0]?.cents ?? 0)),
  }
}

export function priceLabel(prices: ProductPrice[]): string {
  return prices
    .map((p) => {
      // Cents are shown only when the price has them.
      const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency, minimumFractionDigits: p.cents % 100 ? 2 : 0, maximumFractionDigits: p.cents % 100 ? 2 : 0 }).format(p.cents / 100)
      return p.interval ? `${amount}/${p.interval}` : amount
    })
    .join(' · ')
}

export const isProductId = (v: string) => /^prod_[A-Za-z0-9]+$/.test(v)
// Blank clears the setting.
export const isCredits = (v: string) => v === '' || /^\d{1,6}$/.test(v)
export function isRedirect(v: string): boolean {
  if (!v) return true
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol)
  } catch {
    return false
  }
}
