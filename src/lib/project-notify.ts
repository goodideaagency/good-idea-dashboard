import { createAdminClient } from '@/lib/supabase/admin'
import { recordChange } from '@/lib/notification-batches'
import { formatDueDate, todayInBusinessTime } from '@/lib/team-projects'

// Tells an agency about what the team did on one of its projects. This replaces the ClickUp webhook:
// the same short batching window and the same in-app plus email fan-out (notification-batches.ts),
// now started directly from what the team does in the workspace.
//
// It never throws. A notification that fails must not undo or block the change that caused it.

export type AgencyEvent =
  | { kind: 'comment'; actor: string; text: string; authorUserId?: string }
  | { kind: 'status'; actor: string; statusLabel: string }
  | { kind: 'due_date'; actor: string; dueDate: string | null }
  | { kind: 'file'; actor: string; fileName: string }

export async function notifyAgency(projectId: string, event: AgencyEvent): Promise<void> {
  try {
    const admin = createAdminClient()
    const { data: project } = await admin
      .from('projects')
      .select('id, title, account_id, comments_as_assignee, client_assignee')
      .eq('id', projectId)
      .maybeSingle()
    if (!project) return

    // When "comments show the assigned person" is on, every team name an agency could see is that
    // person's name, so the notification must not name anyone else.
    let actor = event.actor
    if (project.comments_as_assignee && project.client_assignee) {
      const { data: assignee } = await admin
        .from('staff')
        .select('display_name')
        .eq('user_id', project.client_assignee as string)
        .maybeSingle()
      if (assignee?.display_name) actor = assignee.display_name as string
    }

    const at = new Date().toISOString()
    const taskName = project.title as string
    if (event.kind === 'comment') {
      const text = event.text.replace(/\s+/g, ' ').trim().slice(0, 200)
      await recordChange(project.account_id as string, project.id as string, 'comment', {
        type: 'comment',
        detail: `${actor} commented${text ? `: "${text}"` : ''}`,
        actor,
        at,
        taskName,
        authorUserId: event.authorUserId,
      })
      return
    }
    if (event.kind === 'status') {
      await recordChange(project.account_id as string, project.id as string, 'field_change', {
        type: 'taskStatusUpdated',
        detail: `${actor} changed the status to "${event.statusLabel}"`,
        actor,
        at,
        taskName,
      })
      return
    }
    if (event.kind === 'due_date') {
      await recordChange(project.account_id as string, project.id as string, 'field_change', {
        type: 'taskDueDateUpdated',
        detail: `${actor} updated the due date${event.dueDate ? ` to ${formatDueDate(event.dueDate, todayInBusinessTime())}` : ''}`,
        actor,
        at,
        taskName,
      })
      return
    }
    await recordChange(project.account_id as string, project.id as string, 'field_change', {
      type: 'taskAttachmentUpdated',
      detail: `${actor} added a new file`,
      actor,
      at,
      taskName,
    })
  } catch (error) {
    console.error('notifyAgency failed', error)
  }
}
