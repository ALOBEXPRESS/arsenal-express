import { gsap } from 'gsap'

// React Query structurally shares metadata, so track the asset and its short reveal window.
const readyAt = new Map<string, number>()
const revealed = new WeakMap<Element, string>()

export function markThumbnailReady(assetId: string) {
  readyAt.set(assetId, performance.now())
  window.setTimeout(() => {
    if (performance.now() - (readyAt.get(assetId) ?? 0) >= 1000) readyAt.delete(assetId)
  }, 1100)
}

export function revealThumbnail(element: HTMLElement | null, assetId?: string) {
  if (!element || !assetId || !readyAt.has(assetId)) return
  if (revealed.get(element) === assetId || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  revealed.set(element, assetId)
  gsap.from(element, { opacity: 0, duration: 0.15, ease: 'power1.out', clearProps: 'opacity' })
}
