import { createAdminClient } from './supabase/admin'
import { scheduleFlush } from './qstash'
import { summarize } from './email-format'

export type BatchItem = {
  type: string // 'comment' | 'taskStatusUpdated' | 'taskDueDateUpdated' | 'taskAttachmentUpdated'
  detail: string
  actor: string
  at: string // ISO
  taskName: string
  // Set when this change was the platform itself posting on behalf of a
  // specific agency user (see platform_comment_markers) -- used to skip
  // notifying that exact person about their own comment.
  authorUserId?: string
}

const COMMENT_WINDOW_SECONDS = 2 * 60
const FIELD_CHANGE_WINDOW_SECONDS = 60 * 60

// Adds a change to a task's open batch (comment or field_change), creating a
// new one -- and scheduling its flush -- if none is currently open. The
// window is fixed at open time (not a sliding debounce), so a task with
// continuous activity still flushes on schedule instead of never. The database
// does it in one step (migration 0054), so simultaneous changes are all kept.
export async function recordChange(
  accountId: string,
  taskId: string,
  category: 'comment' | 'field_change',
  item: BatchItem
): Promise<void> {
  const windowSeconds = category === 'comment' ? COMMENT_WINDOW_SECONDS : FIELD_CHANGE_WINDOW_SECONDS
  const { data: toSchedule, error } = await createAdminClient().rpc('add_notification_change', {
    p_account: accountId,
    p_task: taskId,
    p_category: category,
    p_item: item,
    p_window: windowSeconds,
  })
  if (error) throw new Error(`could not record a change: ${error.message}`)
  if (toSchedule) await scheduleFlush(toSchedule as string, windowSeconds)
}

// Called by the scheduled QStash callback once a batch's window has closed.
// Fans the batch out into one in-app alert per user in the owning agency and
// queues the accompanying emails (client-emails.ts sends them). No-ops if the
// batch is missing or already sent. Throws if it could not finish, so the
// caller can be told to try again.
export async function flushBatch(batchId: string): Promise<void> {
  const admin = createAdminClient()

  // Read again if another change arrives between reading and closing.
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: batch, error } = await admin
      .from('notification_batches')
      .select('id, account_id, task_id, category, items, sent_at')
      .eq('id', batchId)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!batch || batch.sent_at) return
    const items = batch.items as BatchItem[]

    const { data: account, error: accountError } = await admin
      .from('accounts')
      .select('id, name, agency_id')
      .eq('id', batch.account_id)
      .maybeSingle()
    if (accountError) throw new Error(accountError.message)
    if (!account) return

    const { data: agencyUsers, error: usersError } = await admin
      .from('agency_users')
      .select('user_id')
      .eq('agency_id', account.agency_id)
    if (usersError) throw new Error(usersError.message)
    // Skip anyone for whom every item in this batch is their own comment --
    // there's nothing new for them to see. If the batch mixes their comment
    // with someone else's activity, they still get notified (about the part
    // that's actually new to them).
    const userIds = (agencyUsers ?? []).map((u) => u.user_id).filter((uid) => items.some((i) => i.authorUserId !== uid))

    const details = items.map((i) => i.detail)
    const { data: closed, error: closeError } = await admin.rpc('close_notification_batch', {
      p_batch: batchId,
      p_count: items.length,
      p_users: userIds,
      p_title: summarize(batch.category, items),
      p_body: details.join('\n'),
      p_url: `/dashboard/projects/${batch.task_id}`,
      // The email subject also names the client, so a recipient who manages several
      // clients can tell which one this is about. The in-app title is unchanged.
      p_subject: summarize(batch.category, items, account.name),
      p_details: details,
    })
    if (closeError) throw new Error(closeError.message)
    if (closed) return
  }
  throw new Error(`batch ${batchId} kept changing while it was being closed`)
}
