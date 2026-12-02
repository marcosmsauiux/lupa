import type { BillingProvider } from './provider'
import { fakeProvider } from './fake'

export type { BillingProvider, ProviderEvent, ProviderPayment, ProviderSubscription, BillingCycle } from './provider'

// Seleção do provedor de cobrança.
//
// Este repositório traz apenas o provedor local. O adaptador de produção
// implementa o contrato de `provider.ts` e é registrado aqui, o que mantém em um
// único arquivo a resposta para "quem cobra neste ambiente".
//
// `BILLING_PROVIDER` sem valor conhecido cai no local em desenvolvimento, e em
// produção falha no boot em vez de subir cobrando de ninguém.
const registry: Record<string, BillingProvider> = {
  fake: fakeProvider,
}

export function billingProvider(): BillingProvider {
  const requested = (process.env.BILLING_PROVIDER ?? 'fake').trim()
  const provider = registry[requested]
  if (provider) return provider
  if (process.env.NODE_ENV === 'production') {
    throw new Error(`BILLING_PROVIDER_UNKNOWN:${requested}`)
  }
  return fakeProvider
}

/** Verdadeiro quando o provedor ativo é o local, de simulação. */
export function isLocalBilling() {
  return billingProvider().name === 'fake'
}
