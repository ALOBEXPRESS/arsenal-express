import { gsap } from 'gsap'

const pending = new Set<string>()

export function markArrival(kind: 'tab' | 'asset' | 'sequence-form', id: string) {
  const key = kind + ':' + id
  pending.add(key)
  window.setTimeout(() => pending.delete(key), 5000)
}

export function animateArrival(node: HTMLElement | null, kind: 'tab' | 'asset' | 'sequence-form', id: string) {
  if (!node || !pending.delete(kind + ':' + id)) return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  if (kind === 'sequence-form') {
    gsap.fromTo(node, {boxShadow:'0 0 0 2px hsl(var(--primary) / .8)'}, {
      boxShadow:'0 0 0 5px hsl(var(--primary) / 0)', duration:0.7, clearProps:'boxShadow',
    })
  } else if (kind === 'tab') {
    gsap.fromTo(node, {width:0, opacity:0.45, overflow:'hidden'}, {
      width:node.offsetWidth, opacity:1, duration:0.2, ease:'power2.out', clearProps:'width,opacity,overflow',
    })
  } else {
    gsap.fromTo(node, {y:4, opacity:0.55}, {
      y:0, opacity:1, duration:0.18, ease:'power2.out', clearProps:'transform,opacity',
    })
  }
}
