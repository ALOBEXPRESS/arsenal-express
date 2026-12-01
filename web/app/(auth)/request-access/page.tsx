import { isPlanId } from '@/lib/subscription-plans'
import { RequestAccessForm } from './RequestAccessForm'

export default async function RequestAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ plano?: string | string[] }>
}) {
  const { plano } = await searchParams
  return <RequestAccessForm planId={isPlanId(plano) ? plano : undefined} />
}
