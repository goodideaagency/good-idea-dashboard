// Which attachments show as a picture. Only these four: never SVG, which can carry scripts, and
// everything else stays a plain file that downloads.
export const PREVIEW_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

export function isPreviewImage(fileName: string): boolean {
  return /\.(png|jpe?g|gif|webp)$/i.test(fileName)
}

export type FileSource = 'project' | 'account'

export function previewSrc(fileId: string, source: FileSource = 'project'): string {
  return `/api/files/${fileId}/preview${source === 'account' ? '?from=account' : ''}`
}
