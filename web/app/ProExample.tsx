'use client'

import { useState } from 'react'
import styles from './home.module.css'

// Cenários calculados por calculateSellingPrice na Calculadora de Dropshipping.
const scenarios = [
  { freight: 10, price: '101,64', fees: '17,28', profit: '22,36' },
  { freight: 20, price: '118,03', fees: '20,07', profit: '25,97' },
]

export function ProExample() {
  const [selected, setSelected] = useState(0)
  const scenario = scenarios[selected]
  return <div className={styles.calculator}>
    <div>
      <p className={styles.kicker}>Calculadora de Dropshipping · Pro</p>
      <h3>Quanto cobrar quando o frete sobe?</h3>
      <p>Simule um anúncio clássico do Mercado Livre. Compare dois custos de frete para manter uma margem de 22% em cada venda.</p>
      <a className={styles.toolLink} href="https://dropshiepping-calculator.vercel.app/">Abrir calculadora completa ↗</a>
    </div>
    <div className={styles.sim}>
      <p>Produto <b>R$ 50</b> · Embalagem <b>R$ 2</b><br />Comissão <b>13%</b> · Taxa de pagamento <b>4%</b></p>
      <fieldset><legend>Frete pago pelo vendedor</legend>{scenarios.map((item, i) =>
        <label key={item.freight}><input type="radio" name="frete" checked={selected === i} onChange={() => setSelected(i)} /> R$ {item.freight}</label>)}</fieldset>
      <div aria-live="polite" aria-atomic="true"><small>Preço de venda sugerido</small><strong>R$ {scenario.price}</strong>
        <p>Taxas de R$ {scenario.fees} · Lucro de <b>R$ {scenario.profit}</b> por venda</p></div>
    </div>
  </div>
}
