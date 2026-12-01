export const PLAN_IDS = ['basico', 'pro'] as const
export type PlanId = typeof PLAN_IDS[number]

export const PLANS = {
  basico: { name: 'Básico', price: '29,90', benefit: 'Para quem edita vídeos e quer manter as publicações em dia.' },
  pro: { name: 'Pro', price: '79,90', benefit: 'Para quem também vende produtos e precisa decidir quanto cobrar.' },
} satisfies Record<PlanId, { name: string; price: string; benefit: string }>

export function isPlanId(value: unknown): value is PlanId {
  return value === 'basico' || value === 'pro'
}
