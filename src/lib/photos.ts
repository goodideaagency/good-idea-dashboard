import { createAdminClient } from '@/lib/supabase/admin'
import { buildPhotoMap, photoUrl, type PhotoRow } from '@/lib/photo-map'

// Which photos a screen may show: the team sees everyone's, an agency sees the team's and its own.
export async function loadPhotos(viewer: { userId: string; agencyId?: string | null; team?: boolean }) {
  const db = createAdminClient()
  const [photos, staff, members] = await Promise.all([
    db.from('user_photos').select('user_id, name, updated_at'),
    db.from('staff').select('user_id, display_name'),
    viewer.agencyId ? db.from('agency_users').select('user_id').eq('agency_id', viewer.agencyId) : Promise.resolve({ data: [] }),
  ])
  // A missing photo is never worth breaking a page over.
  const staffNames = new Map((staff.data ?? []).map((s) => [s.user_id as string, s.display_name as string]))
  const own = new Set((members.data ?? []).map((m) => m.user_id as string))
  const rows: PhotoRow[] = (photos.data ?? [])
    .filter((p) => viewer.team || p.user_id === viewer.userId || staffNames.has(p.user_id) || own.has(p.user_id))
    .map((p) => ({ userId: p.user_id as string, name: staffNames.get(p.user_id) ?? (p.name as string), version: Date.parse(p.updated_at as string) }))
  const mine = rows.find((r) => r.userId === viewer.userId)
  return { map: buildPhotoMap(rows), mine: mine ? photoUrl(mine.userId, mine.version) : null }
}
