import { NextRequest, NextResponse } from 'next/server'
import { flushBatch } from '@/lib/notification-batches'
import { sendClientEmails } from '@/lib/client-emails'

// Called by QStash at a batch's scheduled fires_at time (see qstash.ts).
export async function POST(req: NextRequest) {
  const secret = req.headers.get('x-internal-secret')
  if (!process.env.INTERNAL_FLUSH_SECRET || secret !== process.env.INTERNAL_FLUSH_SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const { batchId } = await req.json()
  if (!batchId) return NextResponse.json({ error: 'missing batchId' }, { status: 400 })

  // Anything but a success makes QStash call again a little later, which picks up what is left.
  try {
    await flushBatch(batchId)
    const { failed } = await sendClientEmails(batchId)
    if (failed) return NextResponse.json({ error: 'email not accepted yet' }, { status: 503 })
  } catch (error) {
    console.error('notification flush failed:', error)
    return NextResponse.json({ error: 'not finished' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
