import { RichTextView } from '@/components/rich-text-view'
import { FileLink } from '@/components/file-link'
import { AttachmentTile } from '@/components/attachment-tile'
import { ImagePreview } from '@/components/image-preview'
import { isPreviewImage, previewSrc } from '@/lib/preview'
import { formatBytes } from '@/lib/files'
import { ConversationComposer } from '@/components/conversation-composer'
import { CommentComposer } from '@/components/comment-composer'
import { deleteFile, deleteItem, editItem } from '@/app/team/(workspace)/conversation-actions'
import type { CommentItem, FileRow, HistoryEntry, NoteItem } from '@/lib/team-data'
import { formatDateTime } from '@/lib/team-projects'
import { Avatar } from '@/components/team-ui'
import { StickToBottom } from '@/components/project-shell'
import type { ReactNode } from 'react'

type Item = (CommentItem | NoteItem) & { masked_as?: string | null }

const smallBtn =
  'rounded border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:border-gray-400'
const linkBtn = 'cursor-pointer text-gray-500 hover:text-gray-900 hover:underline'

// One conversation: the client comments, or the internal notes. Same layout, different wall.
export function ConversationPanel({
  projectId,
  kind,
  items,
  files,
  history,
  isAdmin,
  canPost,
  area = 'team',
  readOnlyNote = 'Your role cannot post here.',
  fill = false,
  collapseAfter,
  afterComposer,
}: {
  projectId: string
  kind: 'comment' | 'note'
  items: Item[]
  files: FileRow[]
  history: Record<string, HistoryEntry[]>
  isAdmin: boolean
  canPost: boolean
  // Who is looking. The agency sees the same conversation without the team-only parts.
  area?: 'team' | 'agency'
  // What to say instead of the composer when posting is closed.
  readOnlyNote?: string
  // Fill the height of the box it sits in: the list scrolls, the writing box stays at the bottom.
  fill?: boolean
  // Show only the newest N, with the older ones behind a "Show earlier" button.
  collapseAfter?: number
  // Something to show under the writing box (the "Comment as" setting).
  afterComposer?: ReactNode
}) {
  const noun = kind === 'comment' ? 'comment' : 'note'
  const visible = items.length
  const older = collapseAfter && items.length > collapseAfter ? items.slice(0, items.length - collapseAfter) : []
  const recent = collapseAfter && items.length > collapseAfter ? items.slice(items.length - collapseAfter) : items

  const renderItem = (it: Item) => {
            const attached = files.filter((f) => (kind === 'comment' ? f.comment_id === it.id : f.note_id === it.id))
            const versions = history[it.id] ?? []
            return (
              <li key={it.id} className="flex items-start gap-3">
                <Avatar name={it.author_label} size={32} />
                <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-gray-500">
                  <span className="text-sm font-semibold text-gray-900">{it.author_label}</span>
                  {area === 'team' && it.author_role_title && (
                    <span className="font-mono text-[10px] uppercase tracking-wide">{it.author_role_title}</span>
                  )}
                  <span>{formatDateTime(it.created_at)}</span>
                  {it.edited_at && !it.deleted && (
                    <span title={`Edited ${formatDateTime(it.edited_at)}`}>
                      (edited{it.edit_count && it.edit_count > 1 ? ` ${it.edit_count} times` : ''})
                    </span>
                  )}
                </p>
                {it.masked_as && (
                  <p className="mt-0.5 text-xs text-amber-800">
                    The agency sees this as written by {it.masked_as}.
                  </p>
                )}

                {it.deleted ? (
                  <p className="mt-1 text-sm italic text-gray-500">
                    This {noun} was deleted. Only the team can still see it.
                  </p>
                ) : null}
                <div className={it.deleted ? 'mt-1 opacity-50' : 'mt-1'}>
                  <RichTextView text={it.body} />
                </div>

                {attached.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-start gap-3">
                    {attached.map((f) => (
                      <div key={f.id} className={area === 'agency' ? 'flex flex-col items-center gap-1' : 'flex items-end gap-1'}>
                        {area === 'agency' ? (
                          <AttachmentTile fileId={f.id} name={f.file_name} size={f.size_bytes} />
                        ) : isPreviewImage(f.file_name) ? (
                          <ImagePreview src={previewSrc(f.id)} name={f.file_name} sizeLabel={formatBytes(f.size_bytes)} look="thread" />
                        ) : (
                          <FileLink fileId={f.id} name={f.file_name} size={f.size_bytes} />
                        )}
                        {!it.deleted && (isAdmin || it.is_mine) && (
                          <form action={deleteFile}>
                            <input type="hidden" name="project_id" value={projectId} />
                            <input type="hidden" name="area" value={area} />
                            <input type="hidden" name="file_id" value={f.id} />
                            <button type="submit" className="text-xs text-gray-500 underline underline-offset-2 hover:text-gray-900" title="Remove this file">
                              remove
                            </button>
                          </form>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {!it.deleted && (
                  <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-2 text-xs">
                    {it.is_mine && (
                      <details className="group">
                        <summary className={linkBtn}>Edit</summary>
                        <form action={editItem} className="mt-2 w-full min-w-[260px]">
                          <input type="hidden" name="project_id" value={projectId} />
                          <input type="hidden" name="area" value={area} />
                          <input type="hidden" name="kind" value={kind} />
                          <input type="hidden" name="id" value={it.id} />
                          <textarea
                            name="body"
                            defaultValue={it.body}
                            rows={4}
                            maxLength={20000}
                            required
                            className="w-full rounded-md border border-[#e7e2d3] bg-white px-3 py-2 text-sm outline-none focus:border-gray-900"
                          />
                          <button type="submit" className={`${smallBtn} mt-2`}>
                            Save changes
                          </button>
                        </form>
                      </details>
                    )}
                    {(it.is_mine || isAdmin) && (
                      <details>
                        <summary className={linkBtn}>Delete</summary>
                        <form action={deleteItem} className="mt-2">
                          <input type="hidden" name="project_id" value={projectId} />
                          <input type="hidden" name="area" value={area} />
                          <input type="hidden" name="kind" value={kind} />
                          <input type="hidden" name="id" value={it.id} />
                          <p className="text-gray-700">
                            Delete this {noun}?{' '}
                            {area === 'agency'
                              ? 'It will disappear from this page.'
                              : kind === 'comment'
                                ? 'The agency will no longer see it.'
                                : ''}{' '}
                            The team keeps a record.
                          </p>
                          <button type="submit" className={`${smallBtn} mt-2 border-red-300 text-red-800`}>
                            Yes, delete it
                          </button>
                        </form>
                      </details>
                    )}
                    {versions.length > 0 && (
                      <details>
                        <summary className={linkBtn}>
                          Edit history ({versions.length})
                        </summary>
                        <ol className="mt-2 space-y-2 border-l border-[#e7e2d3] pl-3">
                          {versions.map((v, i) => (
                            <li key={i}>
                              <p className="text-gray-500">
                                Before the change by {v.edited_by_name} on {formatDateTime(v.edited_at)}:
                              </p>
                              <div className="mt-0.5 bg-[#fbf9f1] px-2 py-1">
                                <RichTextView text={v.body} />
                              </div>
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </div>
                )}
                </div>
              </li>
            )
            }

  return (
    <div className={fill ? 'flex min-h-0 flex-1 flex-col' : ''}>
      <StickToBottom className={fill ? 'flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5' : ''}>
      {/* In a full-height pane the newest comments sit just above the writing box. */}
      <div className={fill ? 'mt-auto' : ''}>
      {visible === 0 ? (
        <p className={fill ? 'text-center text-sm text-gray-500' : 'mt-4 text-sm text-gray-500'}>
          {kind === 'comment' ? 'No comments yet.' : 'No notes yet.'}
        </p>
      ) : (
        <>
          {older.length > 0 && (
            <details className="mt-4">
              <summary className={linkBtn}>
                Show {older.length} earlier {older.length === 1 ? noun : `${noun}s`}
              </summary>
              <ol className="mt-4 space-y-4">{older.map(renderItem)}</ol>
            </details>
          )}
          <ol className={fill ? 'space-y-5' : 'mt-4 space-y-4'}>{recent.map(renderItem)}</ol>
        </>
      )}
      </div>
      </StickToBottom>

      {canPost && kind === 'comment' && area === 'agency' ? (
        <CommentComposer projectId={projectId} />
      ) : canPost ? (
        <ConversationComposer
          projectId={projectId}
          kind={kind}
          placeholder={kind === 'comment' ? 'Write a comment the agency will see…' : 'Write an internal note. Agencies never see this…'}
          buttonLabel={kind === 'comment' ? 'Post comment' : 'Add note'}
        />
      ) : (
        <p className={fill ? 'border-t border-[#ece7d8] px-6 py-3 text-xs text-gray-500' : 'mt-4 text-xs text-gray-500'}>{readOnlyNote}</p>
      )}
      {afterComposer}
    </div>
  )
}
