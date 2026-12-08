import { storageAdmin } from '@/lib/storage/admin'
import { effectiveApiKey } from '@/lib/apiCredentials'

export async function elevenLabsRequest(userId: string, selected: string, isAdmin: boolean, url: string, init: RequestInit) {
  const { data, error } = await storageAdmin().from('user_api_credentials')
    .select('provider').eq('user_id', userId).or('provider.eq.elevenlabs,provider.like.elevenlabs:%').order('provider')
  if (error) throw new Error('Não foi possível consultar as contas ElevenLabs.')
  const accounts = [...new Set([selected, ...data.map(row => String(row.provider))])]
  let lastResponse: Response | undefined
  for (const account of accounts) {
    const key = await effectiveApiKey(userId, account, isAdmin)
    if (!key) continue
    const headers = new Headers(init.headers)
    headers.set('xi-api-key', key)
    const response = await fetch(url, { ...init, headers })
    if (response.ok) return response
    const details = await response.clone().json().catch(() => null)
    const code = details?.detail?.code ?? details?.detail?.status
    const unavailableMusicPlan = selected === 'elevenlabs' && url.endsWith('/music') &&
      (code === 'paid_plan_required' || code === 'feature_not_available')
    if (code !== 'quota_exceeded' && !unavailableMusicPlan) return response
    lastResponse = response
  }
  return lastResponse
}
