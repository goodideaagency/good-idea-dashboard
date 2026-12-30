import { NextRequest, NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { recordPaidProject } from '@/lib/paid-projects'

// Stripe sends the buyer back here after paying for a one-off project. Records
// the payment (same as the webhook, safe to run twice) and opens the form.
export async function GET(request: NextRequest) {
  const sessionId = request.nextUrl.searchParams.get('session_id')
  let destination = new URL('/dashboard', request.url)
  if (!sessionId) return NextResponse.redirect(destination)

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId)
    const row = await recordPaidProject(session)
    if (row) destination = new URL(`/dashboard/paid-project/setup/${row.id}`, request.url)
  } catch (err) {
    console.error('paid project return error:', err)
  }

  return NextResponse.redirect(destination)
}
