// =============================================================================
// Decisão de acesso.
//
// Funções puras, sem banco e sem rede, e é por isso que elas são testáveis de
// graça. Toda a regra de "esta pessoa pode abrir o aplicativo agora" vive aqui,
// e nenhuma linha deste arquivo sabe o nome do provedor de cobrança.
//
// A distinção que organiza tudo:
//
//   billing_status  o que o provedor diz sobre o dinheiro
//   access_status   o que o produto decide sobre o acesso
//
// Elas não são a mesma coisa, e tratar como se fossem é o que produz os dois
// erros clássicos de assinatura: cortar o acesso de quem pagou e manter o
// acesso de quem foi reembolsado.
// =============================================================================

export type BillingStatus =
  | 'active' | 'inactive' | 'paused' | 'past_due' | 'cancel_scheduled'
  | 'canceled' | 'expired' | 'refunded' | 'chargeback' | 'unknown'

export type AccessStatus = 'active' | 'blocked' | 'grace_period'

/**
 * Vocabulário canônico de eventos de cobrança. O adaptador do provedor traduz
 * os nomes dele para estes; o produto só conhece esta lista.
 */
export type BillingEvent =
  | 'PAYMENT_CONFIRMED'
  | 'PAYMENT_OVERDUE'
  | 'PAYMENT_REFUNDED'
  | 'PAYMENT_CHARGEBACK'
  | 'SUBSCRIPTION_CREATED'
  | 'SUBSCRIPTION_CANCELED'
  | 'SUBSCRIPTION_PAUSED'
  | 'SUBSCRIPTION_UPDATED'

/**
 * Decide o acesso a partir do que está gravado. Ordem deliberada:
 *
 *   1. Override manual vence tudo, inclusive pagamento em dia. É o que permite
 *      liberar um acesso de cortesia e bloquear uma conta em disputa sem tocar
 *      na assinatura.
 *   2. Fim do período pago vence status do provedor. Quem cancelou no dia 2 e
 *      pagou até o dia 30 continua entrando até o dia 30.
 *   3. Reembolso e estorno cortam na hora, mesmo com período em aberto.
 */
export function canAccessFromData(
  input: {
    subscription?: {
      billing_status: BillingStatus
      access_status: AccessStatus
      access_until?: string | null
    } | null
    override?: { type: 'grant' | 'block'; starts_at?: string | null; ends_at?: string | null } | null
  },
  now = new Date(),
) {
  if (input.override) {
    const started = !input.override.starts_at || new Date(input.override.starts_at) <= now
    const running = !input.override.ends_at || new Date(input.override.ends_at) > now
    if (started && running) return { allowed: input.override.type === 'grant', reason: `override_${input.override.type}` }
  }

  const subscription = input.subscription
  if (!subscription) return { allowed: false, reason: 'no_subscription' }
  if (subscription.access_status === 'blocked') return { allowed: false, reason: subscription.billing_status }
  if (subscription.access_until && new Date(subscription.access_until) <= now) return { allowed: false, reason: 'expired' }
  if (['refunded', 'chargeback', 'expired', 'inactive'].includes(subscription.billing_status)) {
    return { allowed: false, reason: subscription.billing_status }
  }
  if (subscription.billing_status === 'active') return { allowed: true, reason: 'active' }
  if (subscription.billing_status === 'past_due' && subscription.access_status === 'grace_period') {
    return { allowed: true, reason: 'grace_period' }
  }
  if (
    ['cancel_scheduled', 'canceled', 'paused'].includes(subscription.billing_status)
    && subscription.access_until
    && new Date(subscription.access_until) > now
  ) {
    return { allowed: true, reason: 'paid_period_remaining' }
  }
  return { allowed: false, reason: subscription.billing_status }
}

/**
 * Traduz o motivo técnico em algo que se pode mostrar para a pessoa. Fica junto
 * da decisão de propósito: quando alguém adiciona um estado novo de cobrança, o
 * texto correspondente está no arquivo que ele já abriu.
 */
export function friendlyAccessStatus(reason: string, status?: string | null, until?: string | null) {
  if (reason === 'override_grant' || reason === 'admin') {
    return { title: 'Acesso liberado', detail: 'Sua conta está liberada pela equipe da Lupa.' }
  }
  if (reason === 'past_due' || reason === 'grace_period') {
    return {
      title: 'Pagamento pendente',
      detail: 'Não conseguimos confirmar a renovação. Regularize o pagamento para evitar a interrupção do acesso.',
    }
  }
  if (reason === 'canceled' || reason === 'cancel_scheduled') {
    return {
      title: 'Assinatura cancelada',
      detail: until
        ? `Seu acesso permanece ativo até ${new Date(until).toLocaleDateString('pt-BR')}.`
        : 'Sua assinatura foi cancelada.',
    }
  }
  if (reason === 'refunded') {
    return { title: 'Pagamento reembolsado', detail: 'O acesso foi encerrado porque o pagamento foi reembolsado.' }
  }
  if (reason === 'chargeback') {
    return { title: 'Acesso suspenso', detail: 'O acesso foi suspenso enquanto o pagamento é analisado.' }
  }
  if (reason === 'expired') {
    return {
      title: 'Período encerrado',
      detail: 'Seu período de acesso terminou. Faça uma nova assinatura para continuar.',
    }
  }
  return {
    title: 'Seu acesso à Lupa não está ativo',
    detail: status === 'paused' ? 'A assinatura está pausada.' : 'Assine a Lupa para liberar sua conta.',
  }
}

/**
 * Para onde cada evento de cobrança leva a assinatura. Devolver `null` em
 * evento desconhecido é intencional: um evento que o produto não entende é
 * registrado e ignorado, nunca interpretado como mudança de acesso.
 */
export function billingStateFromEvent(event: string) {
  if (event === 'PAYMENT_CONFIRMED') {
    return { billing: 'active' as BillingStatus, access: 'active' as AccessStatus, reason: 'active' }
  }
  if (event === 'PAYMENT_OVERDUE') {
    return { billing: 'past_due' as BillingStatus, access: 'blocked' as AccessStatus, reason: 'payment_failed' }
  }
  if (event === 'PAYMENT_REFUNDED') {
    return { billing: 'refunded' as BillingStatus, access: 'blocked' as AccessStatus, reason: 'refunded' }
  }
  if (event === 'PAYMENT_CHARGEBACK') {
    return { billing: 'chargeback' as BillingStatus, access: 'blocked' as AccessStatus, reason: 'chargeback' }
  }
  if (event === 'SUBSCRIPTION_CANCELED') {
    return { billing: 'canceled' as BillingStatus, access: 'blocked' as AccessStatus, reason: 'canceled' }
  }
  if (event === 'SUBSCRIPTION_PAUSED') {
    return { billing: 'paused' as BillingStatus, access: 'blocked' as AccessStatus, reason: 'paused' }
  }
  return null
}

/**
 * Chave que liga uma assinatura no provedor a um usuário nosso. Vai como
 * `externalReference` e volta no webhook. O formato é verificado na volta, com
 * o UUID validado: o que chega de fora é texto, não identidade.
 */
export function externalReference(userId: string) {
  return `lupa:${userId}`
}

export function userIdFromReference(reference: unknown) {
  if (typeof reference !== 'string') return null
  const match = /^lupa:([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i
    .exec(reference.trim())
  return match?.[1]?.toLowerCase() ?? null
}

/**
 * Origem pública do produto, usada em link de e-mail e retorno de checkout.
 * Nunca derivada do host da requisição: um link de ativação tem de apontar para
 * o endereço canônico, não para o domínio pelo qual o webhook entrou.
 */
export function siteUrl() {
  const configured = process.env.LUPA_SITE_URL?.trim()
  if (!configured) throw new Error('LUPA_SITE_URL_NOT_CONFIGURED')
  return new URL(configured).origin
}

export function lupaConfirmationLink(site: string, hashedToken: string, type: 'invite' | 'recovery') {
  const link = new URL('/lupaapp/confirmar', site)
  link.searchParams.set('token_hash', hashedToken)
  link.searchParams.set('type', type)
  if (type === 'recovery') link.searchParams.set('mode', 'recovery')
  return link.toString()
}
