import { normalizeCode } from '@/lib/affiliates'

export type NewAffiliate = {
  name: string
  code: string
  contact_email: string | null
  commission_type: 'percent' | 'flat'
  commission_value: number
  commission_months: number | null
  intro_discount_cents: number
  intro_discount_percent: number
  intro_discount_months: number
  notes: string | null
}

// Checks what was typed into "Add affiliate". Returns the row to save, or the reason it cannot be.
export function readAffiliateForm(form: FormData): { ok: true; row: NewAffiliate } | { ok: false; error: string } {
  const text = (k: string) => String(form.get(k) ?? '').trim()
  const num = (raw: string) => Number(raw.replace(/[%$,\s]/g, ''))
  const fail = (error: string) => ({ ok: false as const, error })

  const name = text('name')
  const code = normalizeCode(form.get('code'))
  const type = text('commission_type')
  const amount = text('commission_value')
  const value = num(amount)
  const months = text('commission_months') ? Number(text('commission_months')) : null
  const discountType = text('discount_type') || 'none'
  const discount = discountType === 'none' ? 0 : num(text('discount_value'))
  const discountMonths = Math.floor(Number(text('intro_discount_months')) || 0)

  if (!name) return fail('Enter the affiliate’s name.')
  if (code.length < 3) return fail('Enter a referral code of at least 3 letters or numbers.')
  if (type !== 'percent' && type !== 'flat') return fail('Choose a commission type.')
  if (!amount || !Number.isFinite(value) || value < 0) return fail('Enter the commission amount.')
  if (type === 'percent' && value > 100) return fail('A percentage can’t be over 100.')
  if (months !== null && (!Number.isInteger(months) || months < 1)) return fail('Commission months must be 1 or more, or left blank.')
  if (!['none', 'amount', 'percent'].includes(discountType)) return fail('Choose a discount type.')
  if (discountType !== 'none' && !(Number.isFinite(discount) && discount > 0)) return fail('Enter the discount.')
  if (discountType === 'percent' && discount > 100) return fail('A discount can’t be over 100%.')
  if (discount > 0 && discountMonths < 1) return fail('Enter how many months the discount lasts.')

  return {
    ok: true,
    row: {
      name,
      code,
      contact_email: text('contact_email') || null,
      commission_type: type,
      commission_value: value,
      commission_months: months,
      intro_discount_cents: discountType === 'amount' ? Math.round(discount * 100) : 0,
      intro_discount_percent: discountType === 'percent' ? discount : 0,
      intro_discount_months: discount > 0 ? discountMonths : 0,
      notes: text('notes') || null,
    },
  }
}
