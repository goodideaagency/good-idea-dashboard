import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const no = (status: number) => new Response(null, { status })

// Serves a profile photo to someone signed in who is allowed to see it: the team sees everyone,
// an agency user sees themselves, their own agency and the team.
export async function GET(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params
  if (!UUID.test(userId)) return no(404)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return no(401)

  const db = createAdminClient()
  if (user.id !== userId) {
    const [{ data: staff }, { data: mine }, { data: theirs }] = await Promise.all([
      db.from('staff').select('user_id, active').in('user_id', [user.id, userId]),
      db.from('agency_users').select('agency_id').eq('user_id', user.id),
      db.from('agency_users').select('agency_id').eq('user_id', userId),
    ])
    const viewerIsTeam = (staff ?? []).some((s) => s.user_id === user.id && s.active)
    const targetIsTeam = (staff ?? []).some((s) => s.user_id === userId)
    const agencies = new Set((mine ?? []).map((m) => m.agency_id))
    const sameAgency = (theirs ?? []).some((m) => agencies.has(m.agency_id))
    if (!viewerIsTeam && !targetIsTeam && !sameAgency) return no(404)
  }

  const { data } = await db.storage.from('avatars').download(`${userId}.jpg`)
  if (!data) return no(404)
  return new Response(data, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
