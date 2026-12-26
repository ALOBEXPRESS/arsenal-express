import { readApiJson } from './readApiJson'
import type { TranscriptSegment } from './captions'
export interface Transcript {
  language?: string
  segments: TranscriptSegment[]
  words: { start: number; end: number; word: string }[]
}
// Share concurrent requests between speech adjustment and the caption button.
const pending = new Map<string, Promise<Transcript>>()
export function transcribeAsset(assetId: string, options: { language?: 'en' | 'pt'; refresh?: boolean } = {}): Promise<Transcript> {
  const key = JSON.stringify([assetId, options.language || null, !!options.refresh])
  const existing = pending.get(key)
  if (existing) return existing
  const request = fetch('/api/captions/transcribe', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assetId, ...options }),
  }).then(async response => {
    const data = await readApiJson(response, 'Falha ao analisar as falas')
    return data as Transcript
  }).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
