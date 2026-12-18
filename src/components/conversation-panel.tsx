import { RichTextView } from '@/components/rich-text-view'
import { FileLink } from '@/components/file-link'
import { ConversationComposer } from '@/components/conversation-composer'
import { deleteFile, deleteItem, editItem } from '@/app/team/(workspace)/conversation-actions'
import type { CommentItem, FileRow, HistoryEntry, NoteItem } from '@/lib/team-data'
import { formatDateTime } from '@/lib/team-projects'

type Item = (CommentItem | NoteItem) & { masked_as?: string | null }

const smallBtn =
  'border border-[#e7e2d3] bg-white px-3 py-1.5 text-xs font-semibold text-gray-800 hover:bg-[#f6f1e4]'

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
}) {
  const noun = kind === 'comment' ? 'comment' : 'note'
  const visible = items.length

  return (
    <div>
      {visible === 0 ? (
        <p className="mt-4 text-sm text-gray-500">
          {kind === 'comment' ? 'No comments yet.' : 'No notes yet.'}
        </p>
      ) : (
        <ol className="mt-4 space-y-4">
          {items.map((it) => {
            const attached = files.filter((f) => (kind === 'comment' ? f.comment_id === it.id : f.note_id === it.id))
            const versions = history[it.id] ?? []
            return (
              <li key={it.id} className={`border-l-2 pl-3 ${it.deleted ? 'border-gray-300' : 'border-[#f7cf4a]'}`}>
                <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-gray-500">
                  <span className="text-sm font-semibold text-gray-900">{it.author_label}</span>
                  {it.author_role_title && (
                    <span className="font-mono uppercase tracking-wide">{it.author_role_title}</span>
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
                  <div className="mt-2 flex flex-wrap gap-2">
                    {attached.map((f) => (
                      <div key={f.id} className="flex items-center gap-1">
                        <FileLink fileId={f.id} name={f.file_name} size={f.size_bytes} />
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
                        <summary className="cursor-pointer text-gray-600 underline underline-offset-2">Edit</summary>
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
                            className="w-full border border-[#e7e2d3] bg-white px-3 py-2 text-sm outline-none focus:border-gray-900"
                          />
                          <button type="submit" className={`${smallBtn} mt-2`}>
                            Save changes
                          </button>
                        </form>
                      </details>
                    )}
                    {(it.is_mine || isAdmin) && (
                      <details>
                        <summary className="cursor-pointer text-gray-600 underline underline-offset-2">Delete</summary>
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
                        <summary className="cursor-pointer text-gray-600 underline underline-offset-2">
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
              </li>
            )
          })}
        </ol>
      )}

      {canPost ? (
        <ConversationComposer
          projectId={projectId}
          kind={kind}
          placeholder={
            kind === 'comment'
              ? area === 'agency'
                ? 'Write a comment for the team…'
                : 'Write a comment the agency will see…'
              : 'Write an internal note. Agencies never see this…'
          }
          buttonLabel={kind === 'comment' ? 'Post comment' : 'Add note'}
        />
      ) : (
        <p className="mt-4 text-xs text-gray-500">{readOnlyNote}</p>
      )}
    </div>
  )
}
