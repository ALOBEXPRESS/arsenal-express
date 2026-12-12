import { ProductCards, PlanCards, Disclosure } from './HomeInteractions'
import { createClient } from '@/lib/supabase/server'
import Link from 'next/link'
import { ArrowRight, CalendarClock, Check, Clapperboard, Users } from 'lucide-react'
import { Logo } from '@/components/brand/Logo'
import {HomeLogoLink} from '@/components/brand/HomeLogoLink'
import { PLAN_IDS, PLANS } from '@/lib/subscription-plans'
import { HomeHero } from './HomeHero'
import styles from './home.module.css'

const upcoming = [
  ['Watch', 'Assista aos vídeos com ajuda da IA para localizar falas e cortes.'],
  ['Montagem de apresentação', 'Transforme um briefing em uma sequência de slides.'],
  ['Prompts de “Mulher de Roça”', 'Dê continuidade à personagem e ao cenário rural.'],
  ['Criar Influencer 2.0', 'Reaproveite a aparência e o estilo da sua personagem virtual.'],
  ['Prompts UGC', 'Prepare aberturas, demonstrações de produto e chamadas para ação.'],
]

const questions = [
  ['Preciso instalar o CapCut?', 'Você pode editar no navegador e exportar um MP4. Use o CapCut para computador se quiser continuar a edição do projeto exportado.'],
  ['Existe limite de vídeos ou agendamentos?', 'Os uploads dependem do espaço disponível na sua conta, visível no painel. O formulário de agendamento aceita vídeos de até 4 GB por arquivo. Consulte o suporte para confirmar o volume de publicações que sua conta comporta.'],
  ['Como conecto minha conta do TikTok?', 'Entre no TikTok Scheduler, clique em “Conectar conta TikTok” e conclua a autorização. Depois, selecione a conta ao agendar o vídeo.'],
  ['Quando recebo acesso?', 'O administrador analisa o pedido manualmente. Guarde o código exibido no envio e use “Consultar solicitação” para ver a resposta. Após a aprovação, crie a conta com o mesmo e-mail, confirme o endereço e entre.'],
  ['Como funcionam o pagamento e o cancelamento?', 'Enviar o formulário é gratuito. Fale com o administrador para combinar o pagamento ou solicitar o cancelamento pelo e-mail usado na conta.'],
  ['Onde consigo suporte?', 'Escreva para empresaalob@gmail.com. Se a dúvida for sobre aprovação, tenha o código do pedido em mãos.'],
]

export default async function Home() {
  const client = await createClient()
  const { data: { user } } = await client.auth.getUser()
  return <div className={styles.home}>
    <a className={styles.skip} href="#conteudo">Ir para o conteúdo</a>
    <header className={styles.header}><div className={styles.nav}>
      <HomeLogoLink />
      <nav aria-label="Navegação principal"><a className={styles.sectionLink} href="#recursos">Recursos</a><a href="#planos">Planos</a><Link className={styles.login} href={user ? '/dashboard' : '/login'} prefetch={false}>{user ? 'Abrir painel ↗' : 'Entrar ↗'}</Link></nav>
    </div></header>
    <main id="conteudo" className={styles.wrap}>
      <HomeHero />
      <section id="recursos" className={styles.section}>
        <p className={styles.kicker}>Disponível hoje</p><h2 className={styles.resourcesHeadline}><span>Edite em sequência.</span><strong>Publique no seu horário.</strong></h2>
        <ProductCards>
          <article><Clapperboard aria-hidden /><div><h3>Sync Express</h3><p>Organize clipes e narração na timeline. Ajuste a duração das cenas e exporte o vídeo ou o projeto para o CapCut.</p><Link href="/dashboard/sync">Abrir editor ↗</Link></div></article>
          <article><CalendarClock aria-hidden /><div><h3>TikTok Scheduler</h3><p>Conecte sua conta, prepare os vídeos em lote e escolha a data de cada publicação. O agendador já está disponível e segue em evolução.</p><Link href="/tiktok">Abrir agendador ↗</Link></div></article>
          <article><Users aria-hidden /><div><h3>Painel de Criadores</h3><p>Salve perfis e vídeos de referência, organize contatos e acompanhe cada parceria.</p><a href="/criadores">Abrir painel de criadores ↗</a></div></article>
        </ProductCards>
      </section>
      <section id="planos" className={styles.section}>
        <p className={styles.kicker}>Assinatura mensal</p><h2>Escolha seu plano.</h2>
        <PlanCards>{PLAN_IDS.map(id => {
          const plan = PLANS[id]
          return <article key={id} className={`${styles.plan} ${id === 'pro' ? styles.pro : ''}`}>
            <h3>Plano {plan.name}</h3><p>{plan.benefit}</p>
            <div className={styles.price}><span>R$</span> {plan.price}<small>/mês</small></div>
            <strong>Disponível hoje</strong>
            <ul><li><Check aria-hidden /> Sync Express e TikTok Scheduler</li>
              {id === 'pro' && <li><Check aria-hidden /> Calculadora de Dropshipping para simular preço, taxas e lucro por venda</li>}</ul>
            <p className={styles.futureLine}>Previsto · Prompts Express para TikTok Shop</p>
            <Link className={id === 'pro' ? styles.primary : styles.secondary} href={`/request-access?plano=${id}`}>Solicitar acesso ao {plan.name} <ArrowRight size={17} aria-hidden /></Link>
          </article>
        })}</PlanCards>
        <p className={styles.terms}>Solicitação gratuita e análise manual, sem prazo fixo informado. Consulte a resposta pelo código do pedido. Após a aprovação, cadastre seu e-mail e confirme a conta. Para combinar o pagamento ou o cancelamento, fale com o suporte em <a className="text-primary underline" href="mailto:empresaalob@gmail.com">empresaalob@gmail.com</a>.</p>
      </section>
      <section className={styles.section} id="duvidas"><p className={styles.kicker}>Antes de começar</p><h2>Perguntas frequentes</h2>
        <div className={styles.skillList}>{questions.map(([q,a]) => <Disclosure key={q} heading={<strong>{q}</strong>}><p>{a}</p></Disclosure>)}</div>
      </section>
      <section className={styles.section}><Disclosure upcoming heading={<><span className={styles.kicker}>Em preparação</span><h2>O que vem por aí</h2></>}>
        <div className={styles.futureGrid}><div><h3>Prompts Express</h3><p>Prompts para influenciadores criarem vídeos de produto para o TikTok Shop.</p>
          <dl>{upcoming.map(([name, benefit]) => <div key={name}><dt>{name}</dt><dd>{benefit}</dd></div>)}</dl></div>
          <img src="/demonstracao/criadora.webp" width="357" height="563" loading="lazy" alt="" /></div>
      </Disclosure></section>
      <section className={`${styles.section} ${styles.paymentSection}`} aria-labelledby="pagamentos-titulo">
        <p className={styles.kicker}>Sua assinatura</p><h2 id="pagamentos-titulo">Formas de pagamento</h2>
        <p className={styles.trustCopy}>Combine a forma de pagamento da sua assinatura com o suporte.</p>
        <div className={styles.paymentWindow}>
          <div className={styles.paymentTrack}>
            {[0,1].map(copy=><ul key={copy} className={styles.paymentGroup} aria-hidden={copy===1?true:undefined}>
              {([['visa','Visa'],['48','Mastercard'],['amex','American Express'],['pix','Pix'],['boleto','Boleto'],['gpay','Google Pay'],['paypal','PayPal']] as const).map(([file,label])=><li key={file}><img src={`/home-trust/payments/${file}.png`} alt={label} width="96" height="48" loading="lazy"/></li>)}
            </ul>)}
          </div>
        </div>
      </section>
      <section className={`${styles.section} ${styles.securitySection}`} aria-labelledby="seguranca-titulo">
        <div><p className={styles.kicker}>Segurança e confiança</p><h2 id="seguranca-titulo">Mais tranquilidade em cada etapa.</h2><p className={styles.trustCopy}>Consulte nossa política de privacidade e fale diretamente com o suporte sempre que precisar.</p><Link href="/privacidade">Política de privacidade ↗</Link></div>
        <div className={styles.securityBadges}><div><img src="/home-trust/security/compra%20segura.png" alt="Compra segura" width="160" height="56" loading="lazy"/></div><div><img src="/home-trust/security/privacidade%20protegida.png" alt="Privacidade protegida" width="160" height="56" loading="lazy"/></div></div>
      </section>
    </main>
    <footer className={styles.footer}><Logo /><nav aria-label="Rodapé"><a href="mailto:empresaalob@gmail.com">Contato</a><Link href="/termos">Termos de uso</Link><Link href="/privacidade">Privacidade</Link></nav></footer>
  </div>
}
