import { redirect } from 'next/navigation'

// Checklists and audits are set up on each service.
export default function TeamTemplatesPage() {
  redirect('/team/services')
}
