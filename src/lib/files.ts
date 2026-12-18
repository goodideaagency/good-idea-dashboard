// Rules for files attached to comments and notes. The database and the storage bucket enforce the
// same limits; this file gives people a friendly message before anything is uploaded, and builds the
// storage path (<agency>/<project>/<file id>-<safe name>) the database requires.

export const MAX_FILE_BYTES = 26_214_400 // 25 MB

// Mirrors the allowed types on the private bucket (migration 0028). No web pages, scripts, SVG or programs.
export const ALLOWED_TYPES: readonly string[] = [
  'application/pdf',
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'text/plain', 'text/csv',
  'application/zip',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'video/mp4', 'video/quicktime',
]

const BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  txt: 'text/plain', csv: 'text/csv',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  mp4: 'video/mp4', mov: 'video/quicktime',
}

export const FRIENDLY_TYPES = 'PDF, images (PNG, JPG, GIF, WebP), Word, Excel, PowerPoint, text, CSV, ZIP, MP4 and MOV video'

function extensionOf(name: string): string {
  const i = name.lastIndexOf('.')
  return i < 0 ? '' : name.slice(i + 1).toLowerCase()
}

// Browsers sometimes report an empty or generic type (CSV files especially). Trust a reported type only if
// it is on the list, otherwise go by the ending of the name. Returns null for anything not allowed.
export function guessContentType(name: string, reported: string | null | undefined): string | null {
  const type = (reported ?? '').toLowerCase().split(';')[0].trim()
  if (type && ALLOWED_TYPES.includes(type)) return type
  if (type && type !== 'application/octet-stream') return null // a real type that is not allowed
  return BY_EXTENSION[extensionOf(name)] ?? null
}

// A name that is safe to put in a storage path and to show: no folders, no odd characters.
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  let clean = base.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._ -]/g, '_').replace(/\.{2,}/g, '.').replace(/\s+/g, ' ').trim()
  clean = clean.replace(/^[._ -]+/, '')
  if (!clean) return 'file'
  if (clean.length > 120) {
    const ext = extensionOf(clean)
    const keep = ext ? 120 - ext.length - 1 : 120
    clean = ext ? clean.slice(0, keep) + '.' + ext : clean.slice(0, keep)
  }
  return clean
}

export function buildStoragePath(agencyId: string, projectId: string, fileId: string, name: string): string {
  return `${agencyId}/${projectId}/${fileId}-${safeFileName(name)}`
}

// A client's own files (brand kit, logos) sit in <agency>/accounts/<client>/. The database requires it.
export function buildAccountStoragePath(agencyId: string, accountId: string, fileId: string, name: string): string {
  return `${agencyId}/accounts/${accountId}/${fileId}-${safeFileName(name)}`
}

export type UploadCheck =
  | { ok: true; contentType: string; fileName: string }
  | { ok: false; error: string }

export function validateUpload(file: { name: string; size: number; type?: string | null }): UploadCheck {
  const fileName = safeFileName(file.name)
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: `“${fileName}” is empty.` }
  }
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, error: `“${fileName}” is ${formatBytes(file.size)}. The limit is 25 MB per file.` }
  }
  const contentType = guessContentType(file.name, file.type)
  if (!contentType) {
    return { ok: false, error: `“${fileName}” is not an allowed kind of file. Allowed: ${FRIENDLY_TYPES}.` }
  }
  return { ok: true, contentType, fileName }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`
}
