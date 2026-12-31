import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { createAdminClient } from '@/lib/supabase/admin'
import { PAID_PROJECTS } from '@/lib/service-catalog'
import { groupProducts, splitNames, type ProductCardData, type ProductGroups } from '@/lib/products'

const EVERY = { limit: 10000 }

// Active prices of one kind, gathered by product.
async function cards(type: 'recurring' | 'one_time'): Promise<ProductCardData[]> {
  const prices = await stripe.prices.list({ active: true, type, expand: ['data.product'], limit: 100 }).autoPagingToArray(EVERY)
  const byProduct = new Map<string, ProductCardData>()
  for (const price of prices) {
    const product = price.product as Stripe.Product | Stripe.DeletedProduct | string
    if (!product || typeof product === 'string' || product.deleted) continue
    const meta = product.metadata ?? {}
    const card = byProduct.get(product.id) ?? {
      id: product.id,
      name: product.name,
      prices: [],
      visibleToAll: meta.billing_visible === 'true',
      agencies: splitNames(meta.billing_agency ?? ''),
      onboardingUrl: meta.onboarding_url ?? '',
      creditsPerCycle: meta.credits_per_cycle ?? '',
      creditAmount: meta.credit_amount ?? '',
    }
    card.prices.push({ id: price.id, cents: price.unit_amount ?? 0, currency: (price.currency ?? 'usd').toUpperCase(), interval: price.recurring?.interval ?? null })
    byProduct.set(product.id, card)
  }
  return [...byProduct.values()]
}

export async function loadProducts(): Promise<ProductGroups & { agencyNames: string[]; testMode: boolean }> {
  const [recurring, oneTime, agencies] = await Promise.all([cards('recurring'), cards('one_time'), createAdminClient().from('agencies').select('name').order('name')])
  if (agencies.error) throw new Error(`Could not load agencies: ${agencies.error.message}`)
  return {
    ...groupProducts(recurring, oneTime, new Set(PAID_PROJECTS.map((p) => p.priceId))),
    agencyNames: [...new Set(agencies.data.map((a) => a.name as string))],
    // Stripe's test and live dashboards are different addresses.
    testMode: (process.env.STRIPE_SECRET_KEY ?? '').startsWith('sk_test_'),
  }
}
