'use client'

import { useRef, useState } from 'react'
import { ArrowRight, Play } from 'lucide-react'
import { LazyMotion, domAnimation, m, useReducedMotion } from 'framer-motion'
import styles from './home.module.css'

export function HomeHero() {
  const player = useRef<HTMLVideoElement>(null)
  const [started, setStarted] = useState(false)
  const reduced = useReducedMotion()
  function play() {
    const video = player.current
    if (!video) return
    setStarted(true)
    video.focus({ preventScroll: true })
    video.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' })
    void video.play().catch(() => video.focus())
  }

  return <section className={styles.hero}>
    <div>
      <p className={styles.kicker}><i /> Produção de vídeos para TikTok</p>
      <h1>Monte seus vídeos e deixe os próximos posts do TikTok <em>agendados.</em></h1>
      <p className={styles.lead}>Encaixe seus clipes nas pausas da narração, ajuste a montagem e leve para o CapCut. Depois, organize suas próximas publicações com o agendador.</p>
      <div className={styles.actions}>
        <a className={styles.primary} href="#planos">Ver planos <ArrowRight size={17} aria-hidden /></a>
        <button className={styles.secondary} onClick={play}><Play size={16} aria-hidden /> Ver demonstração</button>
      </div>
      <p className={styles.fromPrice}>A partir de <strong>R$ 29,90/mês.</strong></p>
    </div>
    <LazyMotion features={domAnimation}>
      <m.figure className={styles.demo} initial={false} animate={{ y: 0 }} whileHover={reduced ? undefined : { y: -3 }} transition={{ duration: .2 }}>
        <figcaption><strong>Sync Express</strong><span>Demonstração · 16 s</span></figcaption>
        <div className={styles.screen}>
          <video ref={player} controls={started} playsInline preload="none" tabIndex={0} aria-label="Demonstração do Sync Express" poster="/demonstracao/biblioteca.webp" onPlay={() => setStarted(true)}>
            <source src="/demonstracao/sync-express.mp4" type="video/mp4" />
            <track kind="captions" src="/demonstracao/demonstracao.vtt" srcLang="pt-BR" label="Português" />
          </video>
          {!started && <button className={styles.cover} onClick={play} aria-label="Reproduzir demonstração de Mestre da Montanha">
            <span className={styles.coverCopy}><span>Mestre da Montanha</span><strong>Da narração<br />à cena final.</strong><i><Play size={20} fill="currentColor" /> Assistir</i></span>
          </button>}
        </div>
        <div className={styles.filmstrip} aria-hidden><span>Clipes e voz</span><span>Ajuste</span><span>CapCut</span><span>Resultado</span></div>
      </m.figure>
    </LazyMotion>
  </section>
}
