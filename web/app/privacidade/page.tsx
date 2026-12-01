import Link from 'next/link'

export default function Privacy() {
  return <main className="mx-auto max-w-2xl space-y-6 px-6 py-12 leading-relaxed">
    <Link className="text-primary" href="/">← Arsenal Express</Link>
    <h1 className="font-display text-4xl font-bold">Política de privacidade</h1>
    <h2 className="text-xl font-bold">Solicitação e conta</h2>
    <p>Usamos seu nome, e-mail e plano solicitado para analisar o pedido e gerenciar o acesso. O administrador consulta essas informações. Guarde o código de acompanhamento, que permite consultar a situação do pedido.</p>
    <h2 className="text-xl font-bold">Mídias e serviços conectados</h2>
    <p>O Arsenal Express usa o Supabase para conta e dados dos projetos e o Cloudflare R2 para armazenar mídias. Os recursos de transcrição e narração podem enviar áudio à OpenAI e texto ao Google para produzir legendas e voz. Ao agendar publicações, o serviço de agendamento processa a conta conectada, a mídia e os dados do post.</p>
    <h2 className="text-xl font-bold">Contato sobre seus dados</h2>
    <p>Para solicitar informações, correção ou exclusão de dados, escreva para <a className="text-primary" href="mailto:empresaalob@gmail.com">empresaalob@gmail.com</a> com o e-mail da conta.</p>
  </main>
}
