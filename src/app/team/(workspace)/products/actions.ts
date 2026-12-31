'use server'

// Saving a product writes the same Stripe metadata the live Products page writes, which is what the
// agency's plan picker, checkout and credit grants read. Super Admins only.

import { revalidatePath } from 'next/cache'
import { getTeamContext } from '@/lib/team-auth'
import { stripe } from '@/lib/stripe'
import { isCredits, isProductId, isRedirect } from '@/lib/products'

export type SaveState = { saved: number; error: string | null }

async function save(state: SaveState, productId: string, metadata: Record<string, string>): Promise<SaveState> {
  try {
    await stripe.products.update(productId, { metadata })
  } catch (error) {
    console.error('save product:', error instanceof Error ? error.message : error)
    return { ...state, error: 'Stripe did not save that. Please try again.' }
  }
  revalidatePath('/team/products')
  revalidatePath('/dashboard', 'layout')
  return { saved: state.saved + 1, error: null }
}

async function check(formData: FormData) {
  const ctx = await getTeamContext()
  if (!ctx || ctx.role !== 'admin') return { error: 'Only a Super Admin can change products.' }
  const productId = String(formData.get('product_id') ?? '')
  return isProductId(productId) ? { productId } : { error: 'That product could not be found.' }
}

export async function saveProduct(state: SaveState, formData: FormData): Promise<SaveState> {
  const found = await check(formData)
  if (!found.productId) return { ...state, error: found.error! }

  const metadata: Record<string, string> = {
    // An empty value removes the setting in Stripe (hidden, or no redirect).
    billing_visible: formData.get('visible') === 'on' ? 'true' : '',
    billing_agency: formData.getAll('agency').map((v) => String(v).trim()).filter(Boolean).join(', '),
  }
  // One-off projects have no renewal, so their cards carry visibility only.
  if (formData.get('one_off') !== 'true') {
    const onboarding = String(formData.get('onboarding_url') ?? '').trim()
    const credits = String(formData.get('credits_per_cycle') ?? '').trim()
    if (!isRedirect(onboarding)) return { ...state, error: 'The redirect must be a web address starting with https://.' }
    if (!isCredits(credits)) return { ...state, error: 'Credits must be a whole number.' }
    metadata.onboarding_url = onboarding
    metadata.credits_per_cycle = credits
  }
  return save(state, found.productId, metadata)
}

export async function saveTopup(state: SaveState, formData: FormData): Promise<SaveState> {
  const found = await check(formData)
  if (!found.productId) return { ...state, error: found.error! }
  const credits = String(formData.get('credit_amount') ?? '').trim()
  if (!isCredits(credits)) return { ...state, error: 'Credits must be a whole number.' }
  return save(state, found.productId, { credit_amount: credits })
}
