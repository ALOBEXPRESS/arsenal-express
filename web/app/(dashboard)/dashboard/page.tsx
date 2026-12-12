import { ArrowUpRight, CalendarClock, UsersRound } from 'lucide-react'
import { LogoMark } from '@/components/brand/Logo'
import styles from './tools.module.css'

const tools = [
  {
    name: 'Sync Express', href: '/dashboard/sync', theme: styles.sync,
    description: 'Monte sequências, sincronize a narração e exporte seus vídeos.',
    action: 'Ver meus projetos', mark: <LogoMark className="h-16 w-16" />,
  },
  {
    name: 'TikTok Scheduler', href: '/tiktok', theme: styles.schedule,
    description: 'Organize a fila de vídeos e agende publicações nas suas contas.',
    action: 'Abrir agendador', mark: <CalendarClock aria-hidden />,
  },
  {
    name: 'Painel de Criadores', href: '/criadores', theme: styles.creators,
    description: 'Reúna referências, organize contatos e acompanhe suas parcerias.',
    action: 'Abrir painel', mark: <UsersRound aria-hidden />,
  },
]

export default function DashboardPage() {
  return (
    <section className={styles.workspace}>
      <h1 className="font-display text-4xl font-extrabold tracking-tight">Suas ferramentas</h1>
      <nav aria-label="Ferramentas do Arsenal Express" className={styles.grid}>
        {tools.map(tool => (
          <a key={tool.href} href={tool.href} className={`${styles.card} ${tool.theme}`}>
            <div className={styles.art} aria-hidden>
              <div className={styles.mark}>{tool.mark}</div>
            </div>
            <div className={styles.body}>
              <h2 className="font-display">{tool.name}</h2>
              <p>{tool.description}</p>
              <span>{tool.action}<ArrowUpRight size={18} aria-hidden /></span>
            </div>
          </a>
        ))}
      </nav>
    </section>
  )
}
