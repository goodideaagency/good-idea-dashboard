import type { CycleRecord } from '@/lib/team-data'
import { shortDate } from './format'

// "Past rounds (3)": one line per finished round, with the report and anything late underneath.
export function PastRounds({ cycles, noun }: { cycles: CycleRecord[]; noun: string }) {
  if (cycles.length === 0) return null
  return (
    <details className="pp-rounds">
      <summary>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#9ca3af' }} aria-hidden>
          <path d="M6 9l6 6 6-6" />
        </svg>
        <span>
          Past {noun} ({cycles.length})
        </span>
      </summary>
      {cycles.map((c) => {
        const done = c.checklist.filter((x) => x.done).length
        return (
          <div key={c.id} className="pp-rrow">
            <div className="pp-top">
              <span>
                {shortDate(c.due_date ?? c.completed_on)} · {done} of {c.checklist.length}
              </span>
              <span>{c.completed_by_name}</span>
            </div>
            {c.late_days > 0 && (
              <div className="pp-rep" style={{ color: '#b91c1c' }}>
                {c.late_days} {c.late_days === 1 ? 'day' : 'days'} late
              </div>
            )}
            {c.report && <div className="pp-rep">{c.report}</div>}
          </div>
        )
      })}
    </details>
  )
}
