// =============================================================================
// Assinaturas: criar checkout, processar evento de cobrança, reconciliar.
//
// Este arquivo é o único que escreve nas tabelas de cobrança, e ele fala com o
// provedor só através do contrato em `src/lib/billing/provider.ts`. Nada aqui
// conhece endpoint, cabeçalho ou nome de evento de gateway nenhum.
//
// Três invariantes que explicam o formato do código:
//
//   1. O webhook não processa. Ele grava o evento e responde. Quem processa é
//      esta função, depois, e a linha em `payment_events` é a fila de
//      retentativa. Provedor que não recebe 200 rápido reenvia, e reenvio em
//      cima de processamento pela metade é como se duplica cobrança.
//   2. Idempotência é do banco, não do código. `unique (provider,
//      provider_event_id)` barra o evento repetido antes de qualquer lógica.
//   3. Evento que não dá para atribuir a um usuário é marcado `ignored`, nunca
//      descartado. O mesmo endpoint pode receber evento de outro produto, e
//      silêncio é o que torna um problema de cobrança impossível de investigar.
// =============================================================================
import 'server-only'
import { supabaseAdmin } from '@/lib/supabase'
import { billingProvider } from '@/lib/billing'
import type { ProviderPayment, ProviderSubscription } from '@/lib/billing'
import {
  billingStateFromEvent,
  externalReference,
  siteUrl,
  userIdFromReference,
} from './billing-core'
import { ensureLupaUser, sendLupaBillingEmail, sendLupaPasswordSetupEmail } from './account'
import { sendLupaPush } from './push'
import { getLupaPlan, getLupaPlanFromCycle } from './plans'

type Json = Record<string, unknown>
type LocalSubscription = Json & {
  id: string
  user_id: string
  provider_subscription_id: string | null
  provider_customer_id: string | null
  provider_payment_id?: string | null
  plan_id?: string | null
  billing_status: string
  access_status: string
  access_until?: string | null
  access_reason?: string | null
  started_at?: string | null
  current_period_start?: string | null
  current_period_end?: string | null
  last_payment_at?: string | null
  last_renewal_at?: string | null
  payment_method?: string | null
  canceled_at?: string | null
  refunded_at?: string | null
  raw_subscription?: Json | null
}

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function money(value: unknown) {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

function todayInBrazil() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

/**
 * Fim do período pago. Conta a partir do vencimento da cobrança, não da data em
 * que o evento chegou: webhook atrasado não deve encurtar o acesso de ninguém.
 */
function addCycle(date: string | undefined | null, cycle: string | undefined | null) {
  const source = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? new Date(`${date}T12:00:00Z`) : new Date()
  if (cycle === 'YEARLY') source.setUTCFullYear(source.getUTCFullYear() + 1)
  else source.setUTCMonth(source.getUTCMonth() + 1)
  return source.toISOString()
}

async function localBySubscription(subscriptionId: string | null) {
  if (!subscriptionId) return null
  const provider = billingProvider()
  const result = await supabaseAdmin.from('lupa_subscriptions').select('*')
    .eq('provider', provider.name).eq('provider_subscription_id', subscriptionId).maybeSingle()
  if (result.error) throw new Error('SUBSCRIPTION_LOOKUP_FAILED')
  return result.data as LocalSubscription | null
}

async function localByCustomer(customerId: string | null) {
  if (!customerId) return null
  const provider = billingProvider()
  const result = await supabaseAdmin.from('lupa_subscriptions').select('*')
    .eq('provider', provider.name).eq('provider_customer_id', customerId)
    .order('updated_at', { ascending: false }).limit(1).maybeSingle()
  if (result.error) throw new Error('SUBSCRIPTION_LOOKUP_FAILED')
  return result.data as LocalSubscription | null
}

async function userExists(userId: string | null) {
  if (!userId) return false
  const result = await supabaseAdmin.from('lupa_users').select('id').eq('id', userId).maybeSingle()
  return !result.error && Boolean(result.data)
}

async function upsertSubscription(input: {
  local: LocalSubscription | null
  userId: string
  event: string
  subscription: ProviderSubscription
  payment?: ProviderPayment | null
}) {
  const { local, userId, event, subscription, payment } = input
  const provider = billingProvider()
  const plan = getLupaPlanFromCycle(subscription.cycle, local?.plan_id)
  const state = billingStateFromEvent(event)
  const now = new Date().toISOString()
  const paidAt = text(payment?.paidAt)
  const active = state?.billing === 'active'
  const accessUntil = active
    ? addCycle(payment?.dueDate ?? todayInBrazil(), subscription.cycle)
    : local?.access_until ?? null

  const row: Json = {
    user_id: userId,
    provider: provider.name,
    provider_customer_id: text(subscription.customerId) ?? text(payment?.customerId) ?? local?.provider_customer_id ?? null,
    provider_subscription_id: subscription.id,
    provider_payment_id: text(payment?.id) ?? local?.provider_payment_id ?? null,
    plan_id: plan.id,
    billing_status: state?.billing ?? local?.billing_status ?? 'inactive',
    access_status: state?.access ?? local?.access_status ?? 'blocked',
    access_reason: state?.reason ?? local?.access_reason ?? 'awaiting_payment',
    started_at: text(subscription.createdAt) ?? local?.started_at ?? now,
    current_period_start: active ? (paidAt ?? now) : local?.current_period_start ?? null,
    current_period_end: active ? accessUntil : local?.current_period_end ?? null,
    access_until: active ? accessUntil : local?.access_until ?? null,
    canceled_at: state?.billing === 'canceled' ? now : local?.canceled_at ?? null,
    refunded_at: state?.billing === 'refunded' ? now : local?.refunded_at ?? null,
    last_payment_at: active ? (paidAt ?? now) : local?.last_payment_at ?? null,
    last_renewal_at: active ? (paidAt ?? now) : local?.last_renewal_at ?? null,
    payment_method: text(payment?.method) ?? local?.payment_method ?? null,
    plan_name: plan.name,
    amount: money(payment?.value) ?? money(subscription.value) ?? plan.price,
    currency: 'BRL',
    billing_interval: plan.billingInterval,
    last_event: event,
    last_event_at: now,
    raw_subscription: subscription as unknown as Json,
  }

  const result = local
    ? await supabaseAdmin.from('lupa_subscriptions').update(row).eq('id', local.id).select('id').single()
    : await supabaseAdmin.from('lupa_subscriptions').insert(row).select('id').single()
  if (result.error) throw new Error('SUBSCRIPTION_UPSERT_FAILED')
  return { id: result.data.id as string, state, accessUntil }
}

/**
 * Lança a transação. O tipo não vem do evento: ele é derivado de já existir
 * pagamento aprovado nesta assinatura, o que distingue primeira compra de
 * renovação sem depender do provedor dizer qual é qual.
 */
async function recordTransaction(input: {
  userId: string
  subscriptionId: string
  payment: ProviderPayment
  event: string
}) {
  const { userId, subscriptionId, payment, event } = input
  const provider = billingProvider()
  const paymentId = text(payment.id)
  if (!paymentId) return { newApproval: false }

  const approved = event === 'PAYMENT_CONFIRMED'
  const refund = event === 'PAYMENT_REFUNDED'
  const chargeback = event === 'PAYMENT_CHARGEBACK'
  const failed = event === 'PAYMENT_OVERDUE'

  const previous = await supabaseAdmin.from('transactions').select('id,status,type')
    .eq('provider', provider.name).eq('provider_payment_id', paymentId)
    .in('type', ['initial_payment', 'renewal']).maybeSingle()
  if (previous.error) throw new Error('TRANSACTION_LOOKUP_FAILED')
  const approvedBefore = previous.data?.status === 'approved'

  const priorApproved = await supabaseAdmin.from('transactions').select('id', { count: 'exact', head: true })
    .eq('provider', provider.name).eq('subscription_id', subscriptionId)
    .eq('status', 'approved').neq('provider_payment_id', paymentId)
  if (priorApproved.error) throw new Error('TRANSACTION_LOOKUP_FAILED')

  const type = refund ? 'refund' : chargeback ? 'chargeback'
    : (priorApproved.count ?? 0) > 0 ? 'renewal' : 'initial_payment'
  const status = refund ? 'refunded' : chargeback ? 'chargeback'
    : approved ? 'approved' : failed ? 'failed' : 'pending'

  const result = await supabaseAdmin.from('transactions').upsert({
    user_id: userId,
    subscription_id: subscriptionId,
    provider: provider.name,
    provider_payment_id: paymentId,
    type,
    amount: money(payment.value),
    currency: 'BRL',
    status,
    payment_method: text(payment.method),
    paid_at: text(payment.paidAt),
    raw_reference: payment as unknown as Json,
  }, { onConflict: 'provider,provider_payment_id,type' })
  if (result.error) throw new Error('TRANSACTION_UPSERT_FAILED')

  // `newApproval` distingue "pagamento aprovado agora" de "evento reenviado",
  // e é o que evita avisar duas vezes a mesma venda.
  return { newApproval: approved && !approvedBefore }
}

/**
 * Abre, ou retoma, a assinatura de quem já tem conta.
 *
 * Retomar é o caso comum: a pessoa fechou o checkout e voltou. Criar uma
 * assinatura nova ali geraria duas cobranças para a mesma pessoa, então quando
 * existe assinatura viva no mesmo plano o que se devolve é o link dela.
 */
export async function createOrResumeCheckout(input: {
  userId: string
  name: string
  email: string
  document?: string
  returnPath?: string
  plan?: unknown
}) {
  const provider = billingProvider()
  const plan = getLupaPlan(input.plan)
  const existing = await supabaseAdmin.from('lupa_subscriptions').select('*')
    .eq('provider', provider.name).eq('user_id', input.userId)
    .order('updated_at', { ascending: false }).limit(1).maybeSingle()
  if (existing.error) throw new Error('SUBSCRIPTION_LOOKUP_FAILED')
  const local = existing.data as LocalSubscription | null

  if (local?.billing_status === 'active' && local.access_status === 'active') {
    return { alreadyActive: true, checkoutUrl: null }
  }

  if (
    local?.provider_subscription_id
    && local.plan_id === plan.id
    && !['canceled', 'expired', 'refunded', 'chargeback'].includes(local.billing_status)
  ) {
    const checkoutUrl = await provider.getCheckoutUrl(local.provider_subscription_id)
    if (checkoutUrl) return { alreadyActive: false, checkoutUrl }
    // A fatura ainda não existe. Pedir para tentar de novo é melhor do que
    // criar uma segunda assinatura para a mesma pessoa.
    throw new Error('INVOICE_UNAVAILABLE')
  }

  const reference = externalReference(input.userId)
  const customer = await provider.createCustomer({
    name: input.name || 'Investidor Lupa',
    email: input.email,
    document: input.document,
    externalReference: reference,
  })
  const subscription = await provider.createSubscription({
    customerId: customer.id,
    value: plan.price,
    cycle: plan.cycle,
    description: plan.checkoutDescription,
    externalReference: reference,
    returnUrl: `${siteUrl()}${input.returnPath ?? '/lupaapp/assinatura?retorno=1'}`,
  })
  const stored = await upsertSubscription({
    local: null,
    userId: input.userId,
    event: 'SUBSCRIPTION_CREATED',
    subscription: { ...subscription, customerId: customer.id, value: plan.price, cycle: plan.cycle, externalReference: reference },
  })
  const checkoutUrl = await provider.getCheckoutUrl(subscription.id)
  if (!checkoutUrl) throw new Error('INVOICE_UNAVAILABLE')
  return { alreadyActive: false, checkoutUrl, subscriptionId: stored.id }
}

/**
 * Processa um evento já registrado em `payment_events`.
 *
 * Marca `processing` antes de trabalhar e grava o resultado no fim, então uma
 * execução interrompida fica visível como `processing` velho em vez de
 * desaparecer. Falha devolve `failed` com a mensagem, e o cron tenta de novo.
 */
export async function processBillingEvent(eventId: string) {
  const provider = billingProvider()
  const record = await supabaseAdmin.from('payment_events').select('id,status,payload')
    .eq('provider', provider.name).eq('provider_event_id', eventId).single()
  if (record.error || !record.data) throw new Error('PAYMENT_EVENT_NOT_FOUND')
  if (record.data.status === 'processed' || record.data.status === 'ignored') {
    return { processed: false, reason: 'already_processed' }
  }
  await supabaseAdmin.from('payment_events').update({ status: 'processing', error_message: null })
    .eq('id', record.data.id)

  try {
    const parsed = provider.parseWebhook(record.data.payload)
    if (!parsed) throw new Error('EVENT_PAYLOAD_INVALID')
    const event = parsed.event
    const payment = parsed.payment ?? null
    let subscription = parsed.subscription ?? null

    const subscriptionId = text(payment?.subscriptionId) ?? text(subscription?.id)
    let local = await localBySubscription(subscriptionId)
    if (!local) local = await localByCustomer(text(payment?.customerId) ?? text(subscription?.customerId))
    if (!subscription && subscriptionId) subscription = await provider.getSubscription(subscriptionId)

    const reference = text(subscription?.externalReference) ?? text(payment?.externalReference)
    const referencedUser = userIdFromReference(reference)

    // Compra sem conta: o checkout hospedado cria o cliente dentro do provedor,
    // e é o e-mail dele que provisiona o usuário. Só acontece com pagamento
    // confirmado, que é o único evento que autoriza criar conta.
    let provisionedUser: string | null = null
    if (!local && !referencedUser && event === 'PAYMENT_CONFIRMED') {
      const customerId = text(payment?.customerId) ?? text(subscription?.customerId)
      const customer = customerId ? await provider.getCustomer(customerId) : null
      if (customer?.email) {
        const provisioned = await ensureLupaUser(customer.email, customer.name || 'Investidor Lupa')
        provisionedUser = provisioned.userId
      }
    }

    const userId = local?.user_id
      ?? provisionedUser
      ?? (await userExists(referencedUser) ? referencedUser : null)

    if (!userId || !subscription?.id) {
      await supabaseAdmin.from('payment_events')
        .update({ status: 'ignored', processed_at: new Date().toISOString(), error_message: 'not_a_lupa_subscription' })
        .eq('id', record.data.id)
      return { processed: true, reason: 'not_a_lupa_subscription' }
    }

    if (!local) local = await localBySubscription(subscription.id)
    const beforeBilling = local?.billing_status
    const stored = await upsertSubscription({ local, userId, event, subscription, payment })
    const transaction = payment
      ? await recordTransaction({ userId, subscriptionId: stored.id, payment, event })
      : { newApproval: false }
    await supabaseAdmin.from('payment_events').update({ user_id: userId }).eq('id', record.data.id)

    if (event === 'PAYMENT_CONFIRMED') {
      const user = await supabaseAdmin.from('lupa_users').select('email').eq('id', userId).single()
      const email = user.data?.email
      if (email) {
        const authUser = await supabaseAdmin.auth.admin.getUserById(userId)
        // Quem comprou antes de ter conta recebe o link para criar a senha;
        // quem já tinha conta recebe só o aviso de acesso liberado.
        if (!authUser.error && !authUser.data.user.email_confirmed_at) {
          await sendLupaPasswordSetupEmail(userId, email, `access:${payment?.id ?? subscription.id}`)
        } else {
          await sendLupaBillingEmail(
            userId, email, 'access', `access:${subscription.id}`,
            'Seu acesso à Lupa está liberado',
            `<p>Seu pagamento foi confirmado e o acesso à Lupa está ativo.</p><p><a href="${siteUrl()}/lupaapp/entrar?mode=login">Entrar na Lupa</a></p>`,
          )
        }
      }
      if (transaction.newApproval) {
        const title = beforeBilling === 'active' ? 'Assinatura Lupa renovada' : 'Assinatura Lupa efetuada'
        await supabaseAdmin.from('notifications').insert({
          user_id: userId, audience: 'admin', type: event, channel: 'in_app', status: 'sent',
          title, message: `Pagamento confirmado${email ? ` para ${email}` : ''}.`,
          metadata: { subscription_id: subscription.id, payment_id: payment?.id, event_id: eventId },
          sent_at: new Date().toISOString(),
        })
        await sendLupaPush({
          title,
          body: `Valor: R$ ${Number(payment?.value ?? getLupaPlan('mensal').price).toFixed(2).replace('.', ',')}`,
          url: '/lupaadmin',
          tag: `lupa-${eventId}`,
        })
      }
    }

    if (stored.state && stored.state.billing !== 'active') {
      await supabaseAdmin.from('notifications').insert({
        user_id: userId, audience: 'admin', type: event, channel: 'in_app', status: 'sent',
        title: 'Atualização financeira da Lupa',
        message: `Evento ${event} recebido para a assinatura ${subscription.id}.`,
        metadata: { subscription_id: subscription.id, payment_id: payment?.id, event_id: eventId },
        sent_at: new Date().toISOString(),
      })
    }

    await supabaseAdmin.from('payment_events')
      .update({ status: 'processed', processed_at: new Date().toISOString(), error_message: null })
      .eq('id', record.data.id)
    return { processed: true, reason: 'ok' }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'PROCESSING_FAILED'
    await supabaseAdmin.from('payment_events')
      .update({ status: 'failed', error_message: message.slice(0, 1000) })
      .eq('id', record.data.id)
    return { processed: false, reason: message }
  }
}

/**
 * Reconcilia uma assinatura lendo o provedor, em vez de esperar webhook.
 *
 * Existe porque webhook se perde: provedor fora do ar, deploy no meio da
 * entrega, endpoint desativado por excesso de erro. O estado derivado do último
 * pagamento é o que corrige a divergência.
 */
export async function syncSubscription(subscriptionId: string) {
  const provider = billingProvider()
  const local = await localBySubscription(subscriptionId)
  if (!local) throw new Error('SUBSCRIPTION_NOT_FOUND')
  const subscription = await provider.getSubscription(subscriptionId)
  if (!subscription) throw new Error('PROVIDER_SUBSCRIPTION_NOT_FOUND')

  const payments = await provider.listSubscriptionPayments(subscriptionId)
  payments.sort((a, b) => Date.parse(String(b.dueDate ?? '')) - Date.parse(String(a.dueDate ?? '')))
  const payment = payments[0] ?? null

  let event = 'SUBSCRIPTION_UPDATED'
  if (payment?.status === 'CONFIRMED') event = 'PAYMENT_CONFIRMED'
  else if (payment?.status === 'OVERDUE') event = 'PAYMENT_OVERDUE'
  else if (payment?.status === 'REFUNDED') event = 'PAYMENT_REFUNDED'
  if (subscription.status === 'INACTIVE') event = 'SUBSCRIPTION_PAUSED'
  if (subscription.status === 'EXPIRED') event = 'SUBSCRIPTION_CANCELED'

  const stored = await upsertSubscription({ local, userId: local.user_id, event, subscription, payment })
  return { ...subscription, latest_payment: payment, local_id: stored.id }
}
