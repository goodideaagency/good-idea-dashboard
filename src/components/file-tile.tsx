// The square preview shown for a file that is attached but not sent yet (same as the live platform).
const EXT_STYLES: Record<string, { label: string; className: string }> = {
  pdf: { label: 'PDF', className: 'bg-red-50 text-red-700 ring-red-100' },
  doc: { label: 'DOC', className: 'bg-blue-50 text-blue-700 ring-blue-100' },
  docx: { label: 'DOC', className: 'bg-blue-50 text-blue-700 ring-blue-100' },
  xls: { label: 'XLS', className: 'bg-green-50 text-green-700 ring-green-100' },
  xlsx: { label: 'XLS', className: 'bg-green-50 text-green-700 ring-green-100' },
  csv: { label: 'CSV', className: 'bg-green-50 text-green-700 ring-green-100' },
  ppt: { label: 'PPT', className: 'bg-orange-50 text-orange-700 ring-orange-100' },
  pptx: { label: 'PPT', className: 'bg-orange-50 text-orange-700 ring-orange-100' },
  zip: { label: 'ZIP', className: 'bg-gray-100 text-gray-700 ring-gray-200' },
  mp4: { label: 'MP4', className: 'bg-purple-50 text-purple-700 ring-purple-100' },
  mov: { label: 'MOV', className: 'bg-purple-50 text-purple-700 ring-purple-100' },
}

function extensionStyle(extension: string | null | undefined) {
  const ext = extension?.toLowerCase() ?? ''
  return EXT_STYLES[ext] ?? { label: ext ? ext.slice(0, 4).toUpperCase() : 'FILE', className: 'bg-gray-100 text-gray-700 ring-gray-200' }
}

export function FileTileVisual({ title, extension, thumbnail }: { title: string; extension?: string | null; thumbnail?: string | null }) {
  const style = extensionStyle(extension)
  return (
    <div className="flex h-20 w-20 items-center justify-center overflow-hidden bg-white ring-1 ring-[#ece7d8]">
      {thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumbnail} alt={title} className="h-full w-full object-cover" />
      ) : (
        <span className={`px-2 py-1 text-xs font-mono font-semibold ring-1 ${style.className}`}>{style.label}</span>
      )}
    </div>
  )
}
