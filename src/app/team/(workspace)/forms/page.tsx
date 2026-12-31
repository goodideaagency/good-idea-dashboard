import { redirect } from 'next/navigation'

// Forms now live with the services that use them.
export default function TeamFormsPage() {
  redirect('/team/services?view=templates')
}
