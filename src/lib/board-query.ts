// Reads the table's view (tab, filters, grouping) from the page address.

import { CLIENT_ORDER, INTERNAL_ORDER, type BoardFilters, type GroupKind } from './work-board'

export type BoardParams = { tab?: string; date?: string; group?: string; st?: string; cs?: string; ow?: string; account?: string }

export function parseBoardState(sp: BoardParams, adsRole: boolean): BoardFilters & { group: GroupKind } {
  const tab = (['prog', 'sched', 'all', 'done'] as const).find((t) => t === sp.tab) ?? 'prog'
  const date = (['overdue', 'today', 'week', 'none'] as const).find((d) => d === sp.date) ?? 'any'
  const asked = (['cs', 'is', 'acct'] as const).find((g) => g === sp.group)
  const group = asked && !(adsRole && asked === 'cs') ? asked : adsRole ? 'is' : 'cs'
  const list = (v: string | undefined, allowed?: string[]) => (v ? v.split(',').filter((x) => !allowed || allowed.includes(x)) : [])
  return { tab, date, group, st: list(sp.st, INTERNAL_ORDER), cs: adsRole ? [] : list(sp.cs, CLIENT_ORDER), ow: adsRole ? [] : list(sp.ow) }
}
