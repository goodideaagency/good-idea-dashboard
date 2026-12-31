// Which agencies and accounts a team member can open. Access to a whole agency or account comes
// from the database lists; someone assigned to single projects also gets those projects' agency
// and account, showing only the projects they can see.

type Agency = { id: string; name: string; archived: boolean }
type Account = { id: string; agency_id: string; name: string; archived: boolean }
type ProjectRef = { agency_id: string; agency_name: string; account_id: string; account_name: string }

export function openableScope(agencies: Agency[], accounts: Account[], projects: ProjectRef[]) {
  const a = new Map(agencies.map((x) => [x.id, { id: x.id, name: x.name, archived: x.archived }]))
  const c = new Map(accounts.map((x) => [x.id, { id: x.id, agency_id: x.agency_id, name: x.name, archived: x.archived }]))
  for (const p of projects) {
    if (!a.has(p.agency_id)) a.set(p.agency_id, { id: p.agency_id, name: p.agency_name, archived: false })
    if (!c.has(p.account_id)) {
      c.set(p.account_id, { id: p.account_id, agency_id: p.agency_id, name: p.account_name, archived: false })
    }
  }
  const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name)
  return { agencies: [...a.values()].sort(byName), accounts: [...c.values()].sort(byName) }
}

export type ArchivedIds = { agencies: Set<string>; accounts: Set<string> }

// Work for an archived agency or account is left off the team's lists until it is unarchived.
export function withoutArchived<T extends { agency_id: string; account_id: string | null }>(list: T[], archived: ArchivedIds): T[] {
  return list.filter((x) => !archived.agencies.has(x.agency_id) && !(x.account_id && archived.accounts.has(x.account_id)))
}

type PlanProject = { id: string; account_id: string; title: string; client_status_key: string; client_status_done: boolean }

// The accounts being actively managed, each with what is run for it: an ongoing or repeating project
// that is not finished, or a live subscription (named only when no project says it already).
export function activePlans(
  projects: PlanProject[],
  repeating: Set<string>,
  subscriptions: { account_id: string; product_name: string | null }[],
): Map<string, string[]> {
  const plans = new Map<string, string[]>()
  const add = (account: string, name: string) => {
    const list = plans.get(account) ?? []
    if (!list.includes(name)) list.push(name)
    plans.set(account, list)
  }
  for (const p of projects) {
    if (p.client_status_done) continue
    if (p.client_status_key === 'ongoing' || repeating.has(p.id)) add(p.account_id, p.title)
  }
  const named = new Set(plans.keys())
  for (const s of subscriptions) if (!named.has(s.account_id)) add(s.account_id, s.product_name ?? 'Subscription')
  return plans
}
