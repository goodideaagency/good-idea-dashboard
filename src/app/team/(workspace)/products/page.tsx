import { redirect } from 'next/navigation'
import { getTeamContext } from '@/lib/team-auth'
import { loadProducts } from '@/lib/team-products'
import { ProductBoard } from '@/components/wb/product-board'

export default async function TeamProductsPage() {
  const ctx = await getTeamContext()
  if (!ctx) redirect('/team/login')
  if (ctx.role !== 'admin') redirect('/team')

  let data: Awaited<ReturnType<typeof loadProducts>> | null = null
  try {
    data = await loadProducts()
  } catch (error) {
    console.error('products:', error instanceof Error ? error.message : error)
  }

  return (
    <div className="wb wb-work wb-pr">
      <ProductBoard data={data} />
    </div>
  )
}
