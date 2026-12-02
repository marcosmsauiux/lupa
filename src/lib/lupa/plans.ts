export type LupaPlanKey = 'mensal' | 'anual'

export type LupaPlan = {
  key: LupaPlanKey
  id: 'lupa-founder-monthly' | 'lupa-founder-yearly'
  name: string
  price: number
  cycle: 'MONTHLY' | 'YEARLY'
  billingInterval: '1 month' | '1 year'
  checkoutItemName: string
  checkoutDescription: string
}

function positivePrice(value: string | undefined, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export function getLupaPlan(value: unknown): LupaPlan {
  if (value === 'anual' || value === 'yearly' || value === 'lupa-founder-yearly') {
    return {
      key: 'anual', id: 'lupa-founder-yearly', name: 'Lupa Fundador Anual',
      price: positivePrice(process.env.LUPA_ANNUAL_PRICE, 99.70), cycle: 'YEARLY', billingInterval: '1 year',
      checkoutItemName: 'Lupa - Plano Anual', checkoutDescription: 'Acesso anual à Lupa com renovação automática',
    }
  }
  return {
    key: 'mensal', id: 'lupa-founder-monthly', name: 'Lupa Fundador Mensal',
    price: positivePrice(process.env.LUPA_MONTHLY_PRICE, 9.97), cycle: 'MONTHLY', billingInterval: '1 month',
    checkoutItemName: 'Lupa - Plano Mensal', checkoutDescription: 'Acesso mensal à Lupa com renovação automática',
  }
}

export function getLupaPlanFromCycle(cycle: unknown, fallback?: unknown) {
  if (String(cycle ?? '').toUpperCase() === 'YEARLY') return getLupaPlan('anual')
  if (String(cycle ?? '').toUpperCase() === 'MONTHLY') return getLupaPlan('mensal')
  return getLupaPlan(fallback)
}
