export type PhotoRow = { userId: string; name: string; version: number }

export const photoUrl = (userId: string, version: number) => `/api/avatar/${userId}?v=${version}`

// Screens know people by their shown name, so photos are looked up by it. If two people share a name,
// neither gets a photo rather than risk showing the wrong face.
export function buildPhotoMap(rows: PhotoRow[]): Record<string, string> {
  const map: Record<string, string> = {}
  const seen = new Set<string>()
  for (const r of rows) {
    const key = r.name.trim().toLowerCase()
    if (!key) continue
    if (seen.has(key)) delete map[key]
    else map[key] = photoUrl(r.userId, r.version)
    seen.add(key)
  }
  return map
}
