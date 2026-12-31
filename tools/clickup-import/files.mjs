// Fetching a ClickUp attachment. Only ClickUp's own hosts, only types the app accepts, checked by
// their first bytes and not by their name.

export const MAX_BYTES = 26214400

export function allowedSource(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && /(^|\.)(clickup-attachments\.com|clickup\.com)$/i.test(u.hostname)
  } catch {
    return false
  }
}

export function sniff(bytes) {
  const head = (...b) => b.every((v, i) => bytes[i] === v)
  if (head(0x89, 0x50, 0x4e, 0x47)) return { type: 'image/png', ext: 'png' }
  if (head(0xff, 0xd8, 0xff)) return { type: 'image/jpeg', ext: 'jpg' }
  if (head(0x47, 0x49, 0x46, 0x38)) return { type: 'image/gif', ext: 'gif' }
  if (head(0x25, 0x50, 0x44, 0x46)) return { type: 'application/pdf', ext: 'pdf' }
  if (head(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) return { type: 'image/webp', ext: 'webp' }
  return null
}

export async function download(url, fetchImpl = fetch) {
  if (!allowedSource(url)) throw new Error('not a ClickUp address')
  const res = await fetchImpl(url)
  if (!res.ok) throw new Error(`ClickUp said ${res.status}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('empty or over 25 MB')
  const kind = sniff(bytes)
  if (!kind) throw new Error('not a file type the app accepts')
  return { bytes, ...kind }
}
