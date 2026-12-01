import Link from 'next/link'
import {
  ArrowDown, ArrowRight, ArrowUpRight, CalendarClock, Calculator,
  Check, Clapperboard, Eye, Film, MessageSquare, Mic, Presentation, Sprout, UserRound, Video,
} from 'lucide-react'
import { Logo } from '@/components/brand/Logo'
import { PLAN_IDS, PLANS } from '@/lib/subscription-plans'
import styles from './home.module.css'

const tools = [
  { name: 'Sync Express', icon: Clapperboard, status: 'Edição', description: 'Encaixe seus clipes nas pausas da narração. Ajuste os cortes na timeline e leve a montagem para o CapCut.', href: '/dashboard', action: 'Abrir editor' },
  { name: 'TikTok Scheduler', icon: CalendarClock, status: 'Disponível · em evolução', description: 'Prepare os vídeos em lote e escolha quando cada um vai ao ar no TikTok. Organize a semana antes da hora de postar.', href: '/tiktok', action: 'Abrir agendador' },
  { name: 'Prompts Express', icon: MessageSquare, status: 'Em breve', description: 'Para influenciadores do TikTok Shop: prompts de UGC para transformar um produto em ideias de demonstrações e roteiros de vídeo.' },
  { name: 'Calculadora de Dropshipping', icon: Calculator, status: 'Plano Pro', description: 'Compare custos, preço de venda e margem por produto antes de anunciar uma oferta.', href: 'https://dropshiepping-calculator.vercel.app/', action: 'Abrir calculadora' },
]

const skills = [
  { name: 'Watch', icon: Eye, gain: 'Encontre o trecho que rende um corte.', example: 'A skill assiste ao vídeo para ajudar você a localizar falas e momentos que valem entrar na edição.' },
  { name: 'Montagem de apresentação', icon: Presentation, gain: 'Transforme um briefing em slides.', example: 'Organize o argumento de venda e distribua os pontos principais em uma apresentação para clientes ou parceiros.' },
  { name: 'Prompts de “Mulher de Roça”', icon: Sprout, gain: 'Mantenha a personagem de uma cena para outra.', example: 'Prepare prompts com cenário rural, figurino e jeito de falar para criar uma série com identidade própria.' },
  { name: 'Criar Influencer 2.0', icon: UserRound, gain: 'Dê continuidade à sua influenciadora virtual.', example: 'Defina aparência e estilo em uma referência que você possa reaproveitar nos próximos vídeos.' },
  { name: 'Prompts UGC', icon: Video, gain: 'Mostre o produto em uso.', example: 'Explore aberturas, demonstrações e chamadas para ação como ponto de partida para gravar.' },
]

const cuts = [4.2, 7.8, 3.1, 5.6, 4.9]
const phrases = ['Conheça o produto', 'Veja como funciona', 'Confira o resultado']

function TimelinePreview() {
  return (
    <figure className={styles.preview} aria-label="Exemplo de montagem com cinco cenas alinhadas a uma faixa de narração">
      <figcaption className={styles.previewHead}>
        <span><Clapperboard size={16} aria-hidden /> Sync Express</span>
        <span className={styles.mono}>Prévia da montagem</span>
      </figcaption>
      <div className={styles.tracks} aria-hidden>
        <div className={styles.timecode}><span className={styles.mono}>Tempo da sequência</span><strong>00:25<span>.6</span></strong></div>
        <div className={styles.ruler}><span>00:00</span><span>00:10</span><span>00:20</span></div>
        <div className={styles.cuts}>
          {cuts.map((seconds, index) => (
            <div key={seconds} className={styles.cut} style={{ flexGrow: seconds }}>
              <Film size={17} /><span>{seconds.toLocaleString('pt-BR')}s</span>
              <b>{String(index + 1).padStart(2, '0')}</b>
            </div>
          ))}
        </div>
        <div className={styles.voice}>
          <Mic size={17} />
          {Array.from({ length: 95 }, (_, i) => (
            <i key={i} style={{ height: `${12 + Math.abs(Math.sin(i * .43) * Math.cos(i * .11)) * 85}%` }} />
          ))}
        </div>
        <div className={styles.phrases}>{phrases.map(phrase => <span key={phrase}>{phrase}</span>)}</div>
        <div className={styles.playhead} />
      </div>
      <div className={styles.legend} aria-hidden><span><i /> Cenas</span><span><i /> Narração</span></div>
    </figure>
  )
}

export default function Home() {
  return (
    <div className={styles.home}>
      <a className={styles.skip} href="#conteudo">Ir para o conteúdo</a>
      <header className={styles.header}>
        <div className={styles.nav}>
          <Link href="/" aria-label="Arsenal Express — início"><Logo /></Link>
          <nav aria-label="Navegação principal">
            <a className={styles.sectionLink} href="#ferramentas">Ferramentas</a>
            <a className={styles.sectionLink} href="#skills">Skills</a>
            <a href="#planos">Planos</a>
            <Link className={styles.login} href="/login">Entrar <ArrowUpRight size={15} aria-hidden /></Link>
          </nav>
        </div>
      </header>
      <main id="conteudo" className={styles.wrap}>
        <section className={styles.hero}>
          <div>
            <p className={styles.kicker}><i /> Criação para TikTok e TikTok Shop</p>
            <h1>Do primeiro corte<br />ao <em>post agendado.</em></h1>
            <p className={styles.lead}>Monte vídeos no ritmo da sua voz e deixe as próximas publicações do TikTok agendadas. Com o Pro, calcule também a margem dos produtos que você divulga.</p>
            <div className={styles.actions}>
              <a className={styles.primary} href="#planos">Ver planos <ArrowRight size={18} aria-hidden /></a>
              <span>A partir de <strong>R$ 29,90/mês</strong></span>
            </div>
          </div>
          <TimelinePreview />
        </section>

        <section id="ferramentas" className={styles.section}>
          <p className={styles.kicker}>Ferramentas</p>
          <h2>O que você vai produzir hoje?</h2>
          <div className={styles.toolGrid}>
            {tools.map(({ name, icon: Icon, status, description, href, action }) => (
              <article key={name} className={styles.tool}>
                <div className={styles.toolHead}><Icon aria-hidden /><span className={styles.mono}>{status}</span></div>
                <h3>{name}</h3><p>{description}</p>
                {href && <a href={href} className={styles.toolLink}>{action} <ArrowUpRight size={16} aria-hidden /></a>}
              </article>
            ))}
          </div>
        </section>

        <section id="skills" className={`${styles.section} ${styles.skills}`}>
          <div>
            <p className={styles.kicker}>Biblioteca de skills · em breve</p>
            <h2>Da ideia ao material de criação.</h2>
            <p className={styles.lead}>Conheça as cinco skills em preparação. Abra cada uma para ver como ela pode ajudar no seu próximo trabalho.</p>
          </div>
          {/* O benefício fica visível mesmo com o exemplo recolhido no celular. */}
          <div className={styles.skillList}>
            {skills.map(({ name, icon: Icon, gain, example }) => (
              <details key={name}>
                <summary><Icon size={21} aria-hidden /><span><strong>{name}</strong><small>{gain}</small></span><ArrowDown size={17} aria-hidden /></summary>
                <p>{example}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="planos" className={styles.section}>
          <p className={styles.kicker}>Assinatura mensal</p>
          <h2>Escolha seu plano.</h2>
          <div className={styles.plans}>
            {PLAN_IDS.map(id => {
              const plan = PLANS[id]
              const isPro = id === 'pro'
              return (
                <article key={id} className={`${styles.plan} ${isPro ? styles.pro : ''}`}>
                  <h3>Plano {plan.name}</h3>
                  <p>{plan.benefit}</p>
                  <div className={styles.price}><span>R$</span> {plan.price}<small>/mês</small></div>
                  <ul>
                    {isPro ? <>
                      <li><Check aria-hidden /> Tudo do Plano Básico</li>
                      <li><Check aria-hidden /> Calculadora de Dropshipping para simular preços e margens</li>
                    </> : <>
                      <li><Check aria-hidden /> Sync Express para montar e sincronizar cenas</li>
                      <li><Check aria-hidden /> TikTok Scheduler para agendar publicações</li>
                      <li><Check aria-hidden /> Prompts Express para TikTok Shop (em breve)</li>
                    </>}
                  </ul>
                  {/* A escolha acompanha a solicitação até a revisão do administrador. */}
                  <Link className={isPro ? styles.primary : styles.secondary} href={`/request-access?plano=${id}`}>Solicitar assinatura {plan.name} <ArrowRight size={17} aria-hidden /></Link>
                </article>
              )
            })}
          </div>
          <p className={styles.terms}>O pedido segue para aprovação do administrador. O envio do formulário não gera cobrança.</p>
        </section>
      </main>
      <footer className={styles.footer}><Logo /><a href="#planos">Comparar planos ↑</a></footer>
    </div>
  )
}
