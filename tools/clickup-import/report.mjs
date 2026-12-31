// The practice run's findings, in plain words. Names tasks, never prints a suspected password.

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`

export function report(result, { requests, date }) {
  const accounts = result.agencies.flatMap((a) => a.accounts)
  const projects = accounts.flatMap((a) => a.projects)
  const files = [...projects.flatMap((p) => [...p.clientFiles, ...p.internalFiles]), ...accounts.flatMap((a) => a.profileFiles)]
  const sum = (f) => projects.reduce((n, p) => n + f(p), 0)
  const out = [
    `# ClickUp practice run, ${date}`,
    '',
    'Nothing was changed, in ClickUp or anywhere else.',
    '',
    '## What would come across',
    '',
    `- Agencies: ${result.agencies.length}`,
    `- Accounts: ${accounts.length}`,
    `- Projects: ${projects.length} (${projects.filter((p) => p.legacy.internal).length} with their internal task)`,
    `- Client comments: ${sum((p) => p.comments.length)}; internal notes: ${sum((p) => p.notes.length)}`,
    `- Files: ${files.length} (${mb(files.reduce((n, f) => n + f.size, 0))})`,
    `- Monthly audits with their own date: ${projects.filter((p) => p.audit).length}`,
    `- Projects with form answers: ${projects.filter((p) => p.answers.length).length}`,
    `- ClickUp reads used: ${requests}`,
    '',
    '## People found',
    '',
    ...result.people.map((p) => `- ${p.name}: assigned ${p.assigned}, comments ${p.comments}`),
    '',
    `## Possible passwords (${result.secrets.length})`,
    '',
    ...(result.secrets.length ? result.secrets.map((s) => `- ${s}`) : ['- None found by the automatic check.']),
    '',
    `## Needs a look (${result.warnings.length})`,
    '',
    ...result.warnings.map((w) => `- ${w}`),
    '',
    `## Would be left behind (${result.skipped.length})`,
    '',
    ...result.skipped.map((s) => `- ${s}`),
    '',
    '## Projects',
  ]
  for (const agency of result.agencies) {
    out.push('', `### ${agency.name}`, '', '| Account | Project | Client status | Internal status | Due (internal) | Comments | Notes | Files |', '|---|---|---|---|---|---|---|---|')
    for (const a of agency.accounts) {
      if (!a.projects.length) out.push(`| ${a.name} | (no projects) | | | | | | |`)
      for (const p of a.projects) {
        out.push(`| ${a.name} | ${p.title.replaceAll('|', '/')} | ${p.clientStatus} | ${p.internalStatus} | ${p.internalDue ?? ''} | ${p.comments.length} | ${p.notes.length} | ${p.clientFiles.length + p.internalFiles.length} |`)
      }
    }
  }
  return out.join('\n') + '\n'
}
