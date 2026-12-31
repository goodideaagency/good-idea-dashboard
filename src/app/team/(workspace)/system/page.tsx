import { redirect } from 'next/navigation'
import { PageFrame } from '@/components/page-frame'
import { getTeamContext } from '@/lib/team-auth'
import { checkConnections, type ConnectionState } from '@/lib/system-status'
import '@/components/wb/board.css'
import '@/components/wb/board.generated.css'
import '@/components/wb/system.css'

const PILL: Record<ConnectionState, [color: string, label: string]> = {
  working: ['green', 'Working'],
  broken: ['red', 'Not working'],
  unset: ['gray', 'Not set up'],
}

// Admin -> System, from the approved System mockup. The services are checked as the page opens.
export default async function TeamSystemPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  const connections = await checkConnections()
  return (
    <PageFrame title="System">
    <div className="wb wb-work wb-sys">
        <table>
          <colgroup>
            <col style={{ width: '40%' }} />
            <col style={{ width: '40%' }} />
            <col style={{ width: '20%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Connection</th>
              <th>Provider</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {connections.map((c) => (
              <tr key={c.name} className="item">
                <td>
                  <span className="ttl">{c.name}</span>
                </td>
                <td>{c.provider}</td>
                <td>
                  <span className={`pill l ${PILL[c.state][0]}`}>{PILL[c.state][1]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
    </div>
    </PageFrame>
  )
}
