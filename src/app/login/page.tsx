import { LoginTabs } from './login-tabs'
import { safeNextPath } from '@/lib/safe-next'

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>
}) {
  const { error, next } = await searchParams

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <LoginTabs error={error} next={safeNextPath(next) ?? undefined} />
    </main>
  )
}
