import Link from 'next/link'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { createClient } from '@/lib/supabase/server'
import { feedTime, groupFeed } from '@/lib/notification-feed'
import { markAllNotificationsRead, markNotificationUnread } from './actions'

// What each kind of notification looks like: a tinted round icon (same palette as the status pills).
const ICONS: Record<string, { bg: string; fg: string; path: ReactNode }> = {
  comment: { bg: '#eaf2fe', fg: '#1d5fc4', path: <path d="M5 6h14v9H9l-4 3z" strokeLinejoin="round" /> },
  status: { bg: '#e2f6f1', fg: '#0f7a63', path: <path d="M6 12.5l4 4 8-9" strokeLinecap="round" strokeLinejoin="round" /> },
  due_date: { bg: '#fdf3dc', fg: '#8a5a00', path: <><rect x="5" y="6" width="14" height="13" rx="2" /><path d="M5 10h14M9 4v4M15 4v4" strokeLinecap="round" /></> },
  file: { bg: '#f1f2f4', fg: '#4b5563', path: <path d="M8 12.5l5.5-5.5a3 3 0 0 1 4.2 4.2l-7 7a5 5 0 0 1-7-7l6.5-6.5" strokeLinecap="round" strokeLinejoin="round" /> },
  payment_failed: { bg: '#fdecea', fg: '#c23b2e', path: <path d="M12 7v6M12 17h.01" strokeLinecap="round" /> },
}
const DEFAULT_ICON = { bg: '#f1f2f4', fg: '#4b5563', path: <path d="M7 16V11a5 5 0 0 1 10 0v5l1.5 2h-13zM10 20h4" strokeLinecap="round" strokeLinejoin="round" /> }

function KindIcon({ kind }: { kind: string | null }) {
  const i = (kind && ICONS[kind]) || DEFAULT_ICON
  return (
    <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full" style={{ background: i.bg }}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke={i.fg} strokeWidth="2" aria-hidden>{i.path}</svg>
    </span>
  )
}

export default async function NotificationsPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: notifications } = await supabase
    .from('notifications')
    .select('id, title, body, url, read_at, created_at, kind')
    .order('created_at', { ascending: false })
    .limit(100)

  const list = notifications ?? []
  const unreadCount = list.filter((n) => !n.read_at).length
  const groups = groupFeed(list)

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-semibold tracking-tight text-gray-900">Notifications</h1>
          <p className="mt-1 text-sm text-gray-500">{unreadCount > 0 ? `${unreadCount} unread` : 'You are all caught up.'}</p>
        </div>
        {unreadCount > 0 && (
          <form action={markAllNotificationsRead}>
            <button className="rounded border border-[#e7e2d3] bg-white px-3 py-1.5 text-sm text-gray-800 hover:border-gray-400">
              Mark all read
            </button>
          </form>
        )}
      </div>

      {list.length === 0 ? (
        <div className="mt-8 rounded-md border border-dashed border-[#e7e2d3] bg-white p-8 text-center">
          <p className="text-sm text-gray-500">No notifications yet.</p>
        </div>
      ) : (
        <div className="mt-6">
          {groups.map((g) => (
            <details key={g.key} open className="group mt-6 first:mt-0">
              <summary className="flex cursor-pointer list-none items-center gap-2 py-2 [&::-webkit-details-marker]:hidden">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden className="flex-none transition-transform group-open:rotate-90">
                  <path d="M9 6l6 6-6 6" stroke="#6b7280" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="text-base font-semibold text-gray-900">{g.label}</span>
                <span className="text-sm text-gray-500">{g.items.length}</span>
              </summary>
              <ul>
                {g.items.map((n) => {
                  const failed = n.kind === 'payment_failed'
                  return (
                    <li
                      key={n.id}
                      className={`group/row relative flex items-start gap-3 border-t border-[#f0ece0] px-4 py-3 hover:ring-1 hover:ring-inset hover:ring-[#e7e2d3] ${n.read_at ? 'bg-white' : 'bg-[#f8f6f1]'}`}
                    >
                      <span className={`mt-3 h-2 w-2 flex-none rounded-full ${n.read_at ? 'bg-transparent' : 'bg-[#f7cf4a]'}`} aria-label={n.read_at ? undefined : 'Unread'} />
                      <KindIcon kind={n.kind} />
                      <Link href={`/api/notifications/open/${n.id}`} className="min-w-0 flex-1 after:absolute after:inset-0">
                        <p className={`text-sm ${n.read_at ? 'font-medium' : 'font-semibold'} ${failed ? 'text-[#c23b2e]' : 'text-gray-900'}`}>{n.title}</p>
                        {n.body && <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-sm text-gray-500">{n.body}</p>}
                        {failed && (
                          <span className="mt-2 inline-block rounded bg-[#1a1a1a] px-3 py-1.5 text-xs font-semibold text-white">Complete payment →</span>
                        )}
                      </Link>
                      <div className="flex flex-none flex-col items-end gap-1 text-right">
                        <span className="text-xs text-gray-400">{feedTime(n.created_at)}</span>
                        {n.read_at && (
                          <form action={markNotificationUnread} className="relative z-10 hidden group-hover/row:block">
                            <input type="hidden" name="notification_id" value={n.id} />
                            <button className="text-xs text-gray-500 hover:text-gray-900">Mark as unread</button>
                          </form>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </details>
          ))}
        </div>
      )}
    </div>
  )
}
