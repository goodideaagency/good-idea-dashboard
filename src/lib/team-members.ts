// The rules behind the Team page (built to its approved mockup). No database here, so it can be
// tested on its own and used by both the server and the page.

export type MemberRole = 'admin' | 'account_manager' | 'ads_manager'

export const MEMBER_ROLES: { key: MemberRole; label: string }[] = [
  { key: 'admin', label: 'Super Admin' },
  { key: 'account_manager', label: 'Account Manager' },
  { key: 'ads_manager', label: 'Ads Manager' },
]

export type TreeProject = { id: string; name: string }
export type TreeClient = { id: string; name: string; projects: TreeProject[] }
export type TreeAgency = { id: string; name: string; clients: TreeClient[] }

export type Member = {
  id: string
  name: string
  email: string
  role: MemberRole
  active: boolean
  granted: string[] // agency, client and project ids they were given
  manages: string[] // agency ids they are account manager of
  assigned: string[] // project ids they are assigned to (access comes with the assignment)
  openProjects: number
  lastSignIn: string | null // null = invited, never signed in
  me: boolean
}

export type Access = { agencies: string[]; accounts: string[]; projects: string[] }

export function splitAccess(tree: TreeAgency[], ids: string[]): Access {
  const out: Access = { agencies: [], accounts: [], projects: [] }
  const want = new Set(ids)
  for (const a of tree) {
    if (want.has(a.id)) out.agencies.push(a.id)
    for (const c of a.clients) {
      if (want.has(c.id)) out.accounts.push(c.id)
      for (const p of c.projects) if (want.has(p.id)) out.projects.push(p.id)
    }
  }
  return out
}

// Ticking a level includes everything under it, so anything ticked below it is dropped.
export function toggleAccess(tree: TreeAgency[], ids: string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id)
  const below = new Set<string>()
  for (const a of tree) {
    for (const c of a.clients) {
      if (a.id === id) below.add(c.id)
      if (a.id === id || c.id === id) for (const p of c.projects) below.add(p.id)
    }
  }
  return [...ids.filter((x) => !below.has(x)), id]
}

// The Access column: "Northwind Digital", "Harbor Lights Dental, Cedar & Pine and 1 project".
export function accessSummary(tree: TreeAgency[], m: Pick<Member, 'role' | 'granted' | 'assigned'>): string | null {
  if (m.role === 'admin') return 'Everything'
  const granted = new Set(m.granted)
  const assigned = new Set(m.assigned)
  const names: string[] = []
  let projects = 0
  for (const a of tree) {
    if (granted.has(a.id)) names.push(a.name)
    for (const c of a.clients) {
      if (granted.has(c.id) && !granted.has(a.id)) names.push(c.name)
      if (granted.has(a.id) || granted.has(c.id)) continue
      for (const p of c.projects) if (granted.has(p.id) || assigned.has(p.id)) projects++
    }
  }
  let out = names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '')
  if (projects) out += (out ? ' and ' : '') + `${projects} ${projects === 1 ? 'project' : 'projects'}`
  return out || null
}

// An agency has one account manager. Who already holds it, other than the person being edited?
export function otherManager(members: Member[], agencyId: string, selfId: string): Member | null {
  return (
    members.find((m) => m.active && m.id !== selfId && m.role !== 'ads_manager' && m.manages.includes(agencyId)) ?? null
  )
}

// What to confirm before saving an account manager who takes over agencies.
export function takeovers(tree: TreeAgency[], members: Member[], selfId: string, role: MemberRole, granted: string[]): string[] {
  if (role !== 'account_manager') return []
  return tree
    .filter((a) => granted.includes(a.id))
    .flatMap((a) => {
      const o = otherManager(members, a.id, selfId)
      return o ? [`${o.name} will no longer manage ${a.name}.`] : []
    })
}

export function validateInvite(name: string, email: string, taken: string[] = []): string | null {
  if (!name.trim()) return 'Enter a name.'
  if (name.trim().length > 80) return 'Use a shorter name.'
  if (email.length > 254 || !/^\S+@\S+\.\S+$/.test(email.trim())) return 'Enter a valid email.'
  if (taken.some((t) => t.toLowerCase() === email.trim().toLowerCase())) return 'Someone already uses that email.'
  return null
}

// "Today", "Yesterday", "Dec 15". `today` is the business date (YYYY-MM-DD); times are Florida time.
export function lastSignInLabel(iso: string, today: string): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(iso))
  if (day === today) return 'Today'
  const before = new Date(`${today}T12:00:00Z`)
  before.setUTCDate(before.getUTCDate() - 1)
  if (day === before.toISOString().slice(0, 10)) return 'Yesterday'
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
}
