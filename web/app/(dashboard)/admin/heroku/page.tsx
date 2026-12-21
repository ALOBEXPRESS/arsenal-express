import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const usd = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' })
const money = (value: number | null) => value === null ? 'Indisponível' : usd.format(value)

function amount(value: unknown): number | null {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

type Invoice = { number: number; period_start: string; period_end: string; charges_total: number; credits_total: number; total: number }

async function invoices(token: string) {
  const response = await fetch('https://api.heroku.com/account/invoices', {
    headers: { Accept: 'application/vnd.heroku+json; version=3', Authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error('Invoice request failed')
  const data: unknown = await response.json()
  if (!Array.isArray(data)) throw new Error('Invalid invoice response')
  return (data as Invoice[]).sort((a, b) => b.number - a.number).slice(0, 6)
}

async function creditBalance(token: string) {
  let range: string | null = null
  let cents = 0
  const now = Date.now()

  for (let page = 0; page < 10; page++) {
    const headers = new Headers({
      Accept: 'application/vnd.heroku+json; version=3',
      Authorization: 'Bearer ' + token,
    })
    if (range) headers.set('Range', range)
    const response = await fetch('https://api.heroku.com/account/credits', {
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) throw new Error('Credit request failed')
    const data: unknown = await response.json()
    if (!Array.isArray(data)) throw new Error('Invalid credit response')
    for (const credit of data) {
      const balance = credit?.balance
      const expiry = credit?.expires_at == null ? Infinity : Date.parse(credit.expires_at)
      if (!Number.isSafeInteger(balance) || balance < 0 || Number.isNaN(expiry)) {
        throw new Error('Invalid credit record')
      }
      if (expiry > now) cents += balance
    }
    range = response.headers.get('Next-Range')
    if (!range) return cents / 100
  }
  throw new Error('Incomplete credit response')
}

async function dynoEstimate(token: string) {
  const app = encodeURIComponent(process.env.HEROKU_APP_NAME || 'arsenal-express')
  const response = await fetch('https://api.heroku.com/apps/' + app + '/formation', {
    headers: { Accept: 'application/vnd.heroku+json; version=3', Authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok || response.status === 206) return null
  const data: unknown = await response.json()
  if (!Array.isArray(data) || !data.length) return null

  const monthlyRates = new Map([['basic', 7], ['standard-1x', 25], ['standard-2x', 50]])
  let monthly = 0
  for (const process of data) {
    const quantity = process?.quantity
    if (!Number.isSafeInteger(quantity) || quantity < 0) return null
    if (quantity === 0) continue
    const rate = typeof process.size === 'string' ? monthlyRates.get(process.size.toLowerCase()) : undefined
    if (rate === undefined) return null
    monthly += rate * quantity
  }
  const now = new Date()
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  return { monthly, elapsed: monthly * (now.getTime() - start) / (end - start) }
}

export default async function HerokuUsagePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data, error } = await supabase.rpc('system_access_status')
  if (error || data?.isAdmin !== true) notFound()

  const used = amount(process.env.HEROKU_USAGE_USD)
  const manualCredits = amount(process.env.HEROKU_CREDITS_USD)
  const budget = amount(process.env.HEROKU_MONTHLY_BUDGET_USD)
  const asOf = process.env.HEROKU_USAGE_AS_OF
  const remaining = budget === null || used === null ? null : Math.max(0, budget - used)
  const percent = used === null || budget === null || budget <= 0 ? null : Math.round(100 * used / budget)
  const token = process.env.HEROKU_BILLING_TOKEN
  const [history, apiCredits, estimate] = token ? await Promise.all([
    invoices(token).catch(() => null),
    creditBalance(token).catch(() => null),
    dynoEstimate(token).catch(() => null),
  ]) : [null, null, null]
  const credits = apiCredits ?? manualCredits

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <h1 className="text-2xl font-bold">Uso do Heroku</h1>
      <p className="text-sm text-muted-foreground">O consumo e os valores informados refletem a última consulta manual no Billing{asOf ? ' em ' + asOf : ''}.</p>
      {token && apiCredits === null && (
        <p role="status" className="text-sm text-muted-foreground">
          Saldo da API indisponível. Exibindo o último valor informado, quando disponível.
        </p>
      )}
      <dl className="grid gap-3 sm:grid-cols-3">
        {[
          ['Consumo informado', used],
          [apiCredits === null ? 'Saldo de créditos informado' : 'Créditos ativos via API', credits],
          ['Restante do orçamento mensal', remaining],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg border bg-card p-4">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-xl font-semibold">{money(value as number | null)}</dd>
          </div>
        ))}
      </dl>
      {percent !== null && (
        <div className="space-y-2">
          <progress className="w-full" aria-label="Uso do orçamento mensal" value={Math.min(100, percent)} max={100} />
          <p className={percent >= 80 ? 'font-semibold text-amber-400' : 'text-muted-foreground'}>
            {percent}% do orçamento de {money(budget)} usado. O orçamento do painel não interrompe cobranças.
          </p>
        </div>
      )}
      <section className="space-y-2 rounded-lg border bg-card p-4">
        <h2 className="text-lg font-semibold">Estimativa de dynos deste app</h2>
        {estimate ? (
          <>
            <p>Estimativa acumulada {money(estimate.elapsed)}. Projeção mensal {money(estimate.monthly)}.</p>
            <p className="text-sm text-muted-foreground">
              Considera os dynos configurados agora como se estivessem ativos desde o início do mês.
              Exclui adicionais, execuções avulsas e outros apps. Confira o Billing para o valor oficial.
            </p>
          </>
        ) : <p className="text-sm text-muted-foreground">Estimativa indisponível para esta autorização ou tipo de dyno.</p>}
      </section>
      <a className="underline" href="https://dashboard.heroku.com/account/billing">Abrir Billing no Heroku</a>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Histórico de faturas</h2>
        {history === null ? (
          <p className="text-sm text-muted-foreground">{token ? 'O Heroku não disponibilizou as faturas para esta autorização.' : 'Configure uma autorização de leitura para consultar as faturas.'}</p>
        ) : history.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma fatura disponível.</p>
        ) : (
          <ul className="space-y-2">{history.map(invoice => (
            <li key={invoice.number} className="rounded-lg border p-3">
              <div>{invoice.period_start} a {invoice.period_end}</div>
              <div className="text-sm text-muted-foreground">
                Bruto {money(amount(invoice.charges_total))} | Créditos aplicados {money(amount(invoice.credits_total))} | Total {money(amount(invoice.total))}
              </div>
            </li>
          ))}</ul>
        )}
      </section>
    </main>
  )
}
