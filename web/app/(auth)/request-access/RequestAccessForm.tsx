'use client'

import { useState } from 'react'
import Link from 'next/link'
import { PLANS, type PlanId } from '@/lib/subscription-plans'

export function RequestAccessForm({ planId }: { planId?: PlanId }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [id, setId] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const plan = planId && PLANS[planId]

  async function send(action: 'submit' | 'status') {
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/access-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'submit' ? { action, name, email, plan: planId } : { action, id }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      if (action === 'submit') {
        setId(data.id)
        setMessage('Pedido enviado! Guarde o código abaixo para acompanhar a resposta.')
      } else {
        const statuses: Record<string, string> = {
          approved: 'Aprovado! Crie sua conta com o mesmo e-mail, confirme o endereço e entre.',
          pending: 'Seu pedido está pendente de análise.',
          rejected: 'Seu pedido foi recusado.',
        }
        setMessage(statuses[data.status] || 'Pedido não encontrado. Confira o código.')
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível concluir. Tente novamente.')
    } finally {
      setBusy(false)
    }
  }

  const field = 'mt-1 block w-full rounded-md border border-border bg-input px-3 py-2'
  return (
    <main className="space-y-6">
      <h1 className="text-2xl font-bold">{plan ? `Solicitar assinatura · Plano ${plan.name}` : 'Solicitar acesso'}</h1>
      {plan && <p className="panel flex items-center justify-between gap-3 p-4">
        <strong>R$ {plan.price}/mês</strong><Link className="text-sm text-primary" href="/#planos">Trocar plano</Link>
      </p>}
      <p className="text-sm text-muted-foreground">Envie seu pedido ao administrador. Após a aprovação, você poderá criar a conta com este e-mail.</p>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void send('submit') }}>
        <label className="block text-sm">Nome<input className={field} autoComplete="name" required minLength={2} maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="block text-sm">E-mail que usará na conta<input className={field} type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>
        <button disabled={busy} className="w-full rounded-md bg-primary-fill p-3 font-semibold text-primary-foreground disabled:opacity-50">{busy ? 'Aguarde…' : 'Enviar solicitação'}</button>
      </form>
      {message && <p role="status" className="rounded-md border border-border p-3 text-sm">{message}</p>}
      <form className="space-y-3 border-t border-border pt-5" onSubmit={event => { event.preventDefault(); void send('status') }}>
        <h2 className="font-semibold">Consultar solicitação</h2>
        <label className="block text-sm">Código do pedido<input className={field} required value={id} onChange={e => setId(e.target.value.trim())} /></label>
        <p className="text-xs text-muted-foreground">Guarde este código para consultar seu pedido em qualquer dispositivo.</p>
        <button disabled={busy} className="w-full rounded-md border border-border p-3 disabled:opacity-50">Consultar pedido</button>
      </form>
      <div className="flex justify-between text-sm text-primary"><Link href="/login">Voltar ao login</Link><Link href="/signup">Criar conta após aprovação</Link></div>
    </main>
  )
}
