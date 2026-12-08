'use client'

import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { gsap } from 'gsap'
import styles from './home.module.css'

function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function ProductCards({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const cards = Array.from(root.current!.children)
    if (reducedMotion() || !window.IntersectionObserver) return
    const context = gsap.context(() => {})
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        if (reducedMotion()) continue
        context.add(() => {
          gsap.from(entry.target, {
            opacity: 0, y: 12, duration: 0.3,
            delay: window.matchMedia('(min-width: 42rem)').matches ? cards.indexOf(entry.target) * 0.1 : 0,
            clearProps: 'opacity,transform',
          })
        })
      }
    })
    cards.forEach(card => observer.observe(card))
    return () => { observer.disconnect(); context.revert() }
  }, [])
  return <div ref={root} className={styles.now}>{children}</div>
}

export function PlanCards({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const outline = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const grid = root.current!
    const ring = outline.current!
    let active: HTMLElement | null = null
    const cardAt = (target: EventTarget | null) =>
      target instanceof Element && grid.contains(target) ? target.closest<HTMLElement>('article') : null
    function position(card: HTMLElement | null, immediate = false) {
      const duration = active && !immediate && !reducedMotion() ? 0.18 : 0
      active = card
      if (!card) {
        gsap.killTweensOf(ring)
        gsap.set(ring, { opacity: 0 })
        return
      }
      gsap.to(ring, { x: card.offsetLeft, y: card.offsetTop, width: card.offsetWidth,
        height: card.offsetHeight, opacity: 1, duration, overwrite: true })
    }
    const enter = (event: Event) => position(cardAt(event.target))
    const leave = () => position(cardAt(document.activeElement))
    const blur = (event: FocusEvent) => position(cardAt(event.relatedTarget) ?? grid.querySelector('article:hover'))
    const resize = new ResizeObserver(() => position(active, true))
    grid.querySelectorAll('article').forEach(card => resize.observe(card))
    grid.addEventListener('pointerover', enter)
    grid.addEventListener('pointerleave', leave)
    grid.addEventListener('focusin', enter)
    grid.addEventListener('focusout', blur)
    return () => {
      resize.disconnect()
      gsap.killTweensOf(ring)
      grid.removeEventListener('pointerover', enter)
      grid.removeEventListener('pointerleave', leave)
      grid.removeEventListener('focusin', enter)
      grid.removeEventListener('focusout', blur)
    }
  }, [])
  return <div ref={root} className={styles.plans}>{children}<span ref={outline} aria-hidden className={styles.planOutline} /></div>
}

export function Disclosure({ heading, children, upcoming = false }: {
  heading: ReactNode; children: ReactNode; upcoming?: boolean
}) {
  const details = useRef<HTMLDetailsElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const node = details.current!
    const panel = body.current!
    const summary = node.querySelector('summary')!
    let expanded = node.open
    let motion: gsap.core.Timeline | undefined
    function toggle(event: MouseEvent) {
      event.preventDefault()
      motion?.kill()
      expanded = !expanded
      const start = node.open ? panel.getBoundingClientRect().height : 0
      node.open = true
      const duration = reducedMotion() ? 0 : 0.22
      motion = gsap.timeline({ onComplete: () => {
        node.open = expanded
        panel.style.removeProperty('height')
      } })
      motion.fromTo(panel, { height: start }, { height: expanded ? 'auto' : 0, duration }, 0)
      motion.to(indicator.current, { rotation: expanded ? 45 : 0, duration }, 0)
      if (upcoming && expanded && duration) {
        motion.fromTo(panel.querySelectorAll('h3, h3 + p'), { opacity: 0, y: 7 },
          { opacity: 1, y: 0, duration: 0.22, stagger: 0.09, clearProps: 'opacity,transform' }, 0)
      }
    }
    summary.addEventListener('click', toggle)
    return () => { summary.removeEventListener('click', toggle); motion?.kill() }
  }, [upcoming])
  return <details ref={details} className={upcoming ? styles.upcoming : undefined}>
    <summary>{heading}<span ref={indicator} aria-hidden>＋</span></summary>
    <div ref={body} className={styles.disclosureBody}>{children}</div>
  </details>
}
