// =============================================================================
// Provedor de cobrança local, em memória.
//
// Implementa o mesmo contrato do provedor de produção (`provider.ts`), e é o
// provedor padrão deste repositório. Com ele a assinatura inteira roda na sua
// máquina: criar cliente, abrir checkout, confirmar pagamento, renovar, vencer,
// reembolsar, estornar e cancelar.
//
// Ele não é um mock de teste: o produto fala com ele pelas mesmas funções que
// falaria com um gateway real, e os eventos que ele emite entram pelo mesmo
// webhook, com verificação de token e registro idempotente. O que muda é só
// quem confirma o pagamento, aqui um botão em `/dev/checkout` em vez de um
// cartão de crédito.
//
// O estado vive no processo. Reiniciar o servidor esquece as assinaturas do
// provedor, e isso é proposital: a verdade do produto está no banco, e
// reconciliar com o provedor é justamente o que o cron exercita.
// =============================================================================
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type {
  BillingCycle,
  BillingProvider,
  ProviderCustomer,
  ProviderPayment,
  ProviderSubscription,
} from './provider'

const customers = new Map<string, ProviderCustomer & { document?: string; externalReference: string }>()
const subscriptions = new Map<string, ProviderSubscription>()
const payments = new Map<string, ProviderPayment>()
const checkouts = new Map<string, { subscriptionId: string | null; externalReference: string; value: number; cycle: BillingCycle; successUrl: string }>()

/** Token do webhook no modo local. Em produção não existe valor padrão. */
export const FAKE_WEBHOOK_TOKEN = 'lupa-local-webhook-token'

function token() {
  return process.env.BILLING_WEBHOOK_TOKEN || FAKE_WEBHOOK_TOKEN
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

function addCycle(from: string, cycle: BillingCycle) {
  const date = new Date(`${from}T12:00:00Z`)
  if (cycle === 'YEARLY') date.setUTCFullYear(date.getUTCFullYear() + 1)
  else date.setUTCMonth(date.getUTCMonth() + 1)
  return date.toISOString().slice(0, 10)
}

/** Identificadores com prefixo legível: um id em log diz de onde veio. */
function id(prefix: string) {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`
}

export const fakeProvider: BillingProvider = {
  name: 'fake',

  isConfigured() {
    return true
  },

  async createCustomer(input) {
    const customer = {
      id: id('cus'),
      name: input.name,
      email: input.email,
      document: input.document,
      externalReference: input.externalReference,
    }
    customers.set(customer.id, customer)
    return { id: customer.id, name: customer.name, email: customer.email }
  },

  async getCustomer(customerId) {
    const found = customers.get(customerId)
    return found ? { id: found.id, name: found.name, email: found.email } : null
  },

  async createSubscription(input) {
    const subscription: ProviderSubscription = {
      id: id('sub'),
      customerId: input.customerId,
      value: input.value,
      cycle: input.cycle,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      externalReference: input.externalReference,
    }
    subscriptions.set(subscription.id, subscription)
    // Primeira cobrança nasce pendente, como em cobrança recorrente real: a
    // assinatura existe antes de qualquer dinheiro entrar.
    const payment: ProviderPayment = {
      id: id('pay'),
      subscriptionId: subscription.id,
      customerId: input.customerId,
      value: input.value,
      dueDate: today(),
      status: 'PENDING',
      externalReference: input.externalReference,
    }
    payments.set(payment.id, payment)
    return subscription
  },

  async getSubscription(subscriptionId) {
    return subscriptions.get(subscriptionId) ?? null
  },

  async listSubscriptionPayments(subscriptionId) {
    return [...payments.values()].filter(payment => payment.subscriptionId === subscriptionId)
  },

  async getCheckoutUrl(subscriptionId) {
    if (!subscriptions.has(subscriptionId)) return null
    return `/dev/checkout?assinatura=${encodeURIComponent(subscriptionId)}`
  },

  async createCheckout(input) {
    const session = id('chk')
    checkouts.set(session, {
      subscriptionId: null,
      externalReference: input.externalReference,
      value: input.value,
      cycle: input.cycle,
      successUrl: input.successUrl,
    })
    return { id: session, link: `/dev/checkout?sessao=${encodeURIComponent(session)}` }
  },

  verifyWebhook(req) {
    const received = req.headers.get('x-billing-token') ?? ''
    const expected = token()
    const a = Buffer.from(received, 'utf8')
    const b = Buffer.from(expected, 'utf8')
    return a.length === b.length && timingSafeEqual(a, b)
  },

  parseWebhook(body) {
    if (!body || typeof body !== 'object') return null
    const payload = body as Record<string, unknown>
    const eventId = typeof payload.id === 'string' ? payload.id.trim() : ''
    const event = typeof payload.event === 'string' ? payload.event.trim() : ''
    if (!eventId || !event) return null
    return {
      id: eventId,
      event,
      payment: (payload.payment ?? null) as ProviderPayment | null,
      subscription: (payload.subscription ?? null) as ProviderSubscription | null,
    }
  },
}

// -----------------------------------------------------------------------------
// Simulação. Só o modo local usa o que vem daqui.
// -----------------------------------------------------------------------------

export type FakeOutcome =
  | 'pagar'
  | 'renovar'
  | 'vencer'
  | 'reembolsar'
  | 'estornar'
  | 'cancelar'

const outcomeEvent: Record<FakeOutcome, string> = {
  pagar: 'PAYMENT_CONFIRMED',
  renovar: 'PAYMENT_CONFIRMED',
  vencer: 'PAYMENT_OVERDUE',
  reembolsar: 'PAYMENT_REFUNDED',
  estornar: 'PAYMENT_CHARGEBACK',
  cancelar: 'SUBSCRIPTION_CANCELED',
}

export function fakeCheckoutSession(session: string) {
  return checkouts.get(session) ?? null
}

/**
 * Monta o evento que o provedor local enviaria ao webhook. Devolve o corpo e o
 * cabeçalho, em vez de postar: quem chama é a rota de checkout local, que faz a
 * requisição de verdade para o próprio webhook. O caminho percorrido é o mesmo
 * de um evento externo, incluindo assinatura e deduplicação.
 */
export function fakeEvent(input: {
  outcome: FakeOutcome
  subscriptionId?: string | null
  session?: string | null
}): { body: Record<string, unknown>; headers: Record<string, string> } | null {
  const checkout = input.session ? checkouts.get(input.session) : null
  let subscription = input.subscriptionId ? subscriptions.get(input.subscriptionId) ?? null : null

  // Checkout hospedado cria cliente e assinatura dentro do provedor. É o caso
  // de quem compra antes de ter conta, e é o caminho que provisiona o usuário.
  if (!subscription && checkout) {
    const customer: ProviderCustomer & { externalReference: string } = {
      id: id('cus'),
      name: 'Comprador local',
      email: `comprador+${randomUUID().slice(0, 8)}@exemplo.test`,
      externalReference: checkout.externalReference,
    }
    customers.set(customer.id, customer)
    subscription = {
      id: id('sub'),
      customerId: customer.id,
      value: checkout.value,
      cycle: checkout.cycle,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
      externalReference: checkout.externalReference,
    }
    subscriptions.set(subscription.id, subscription)
    checkout.subscriptionId = subscription.id
  }

  if (!subscription) return null

  const cycle = subscription.cycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY'
  const paid = input.outcome === 'pagar' || input.outcome === 'renovar'
  const payment: ProviderPayment = {
    id: id('pay'),
    subscriptionId: subscription.id,
    customerId: subscription.customerId ?? null,
    value: subscription.value ?? null,
    dueDate: input.outcome === 'renovar' ? addCycle(today(), cycle) : today(),
    paidAt: paid ? new Date().toISOString() : null,
    method: 'LOCAL',
    status: paid ? 'CONFIRMED' : 'PENDING',
    externalReference: subscription.externalReference ?? null,
  }
  payments.set(payment.id, payment)

  if (input.outcome === 'cancelar') {
    subscriptions.set(subscription.id, { ...subscription, status: 'INACTIVE' })
  }

  const event = outcomeEvent[input.outcome]
  // O id do evento é derivado do pagamento, então reenviar o mesmo resultado
  // reenvia o mesmo id, que é exatamente o que o teste de idempotência precisa.
  const eventId = `evt_${createHmac('sha256', 'fake').update(`${event}:${payment.id}`).digest('hex').slice(0, 24)}`

  return {
    body: { id: eventId, event, payment, subscription: subscriptions.get(subscription.id) },
    headers: { 'content-type': 'application/json', 'x-billing-token': token() },
  }
}

/** Limpa o estado do provedor. Usado pelos testes. */
export function resetFakeProvider() {
  customers.clear()
  subscriptions.clear()
  payments.clear()
  checkouts.clear()
}
