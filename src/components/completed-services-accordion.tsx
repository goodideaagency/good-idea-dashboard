import type { ProjectTask } from '@/lib/projects'
import { ProjectBand } from './agency-ui'

// Collapsed by default, below every other status section: completed projects are reference
// material, not something that needs to compete for attention with what is in flight.
export function CompletedServicesAccordion({ rows, today }: { rows: ProjectTask[]; today: string }) {
  return <ProjectBand title="Completed services" status="complete" rows={rows} today={today} defaultOpen={false} />
}
