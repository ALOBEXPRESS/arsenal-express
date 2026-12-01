import Link from 'next/link'

export default function Terms() {
  return <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 leading-relaxed">
    <Link className="text-primary" href="/#planos">← Arsenal Express</Link>
    <h1 className="font-display text-4xl font-bold">Termos de uso</h1>
    <h2 className="text-xl font-bold">Acesso e assinatura</h2>
    <p>Solicite o plano pelo formulário e guarde o código de acompanhamento. O administrador analisa o pedido. O envio não realiza uma cobrança. Confirme as condições de pagamento com o administrador antes de contratar.</p>
    <h2 className="text-xl font-bold">Projetos e publicações</h2>
    <p>Envie materiais que você tem autorização para usar. Confira a montagem, a conta do TikTok e o horário antes de publicar. A publicação depende da autorização e disponibilidade da plataforma conectada.</p>
    <h2 className="text-xl font-bold">Atendimento e cancelamento</h2>
    <p>Para esclarecer condições ou pedir o cancelamento, entre em contato com o e-mail usado na solicitação. <a className="text-primary" href="mailto:empresaalob@gmail.com">empresaalob@gmail.com</a></p>
  </main>
}
