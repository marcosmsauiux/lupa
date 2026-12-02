// =============================================================================
// Contrato do provedor de cobrança.
//
// O produto não conhece nenhum gateway. Ele conhece este contrato, e tudo o que
// é específico de um provedor (endpoints, formato de webhook, nomes de evento)
// fica confinado em um adaptador que implementa estas funções.
//
// Dois motivos práticos para essa fronteira existir:
//
//   1. Trocar de gateway deixa de ser uma refatoração. A Lupa já passou por
//      três provedores; o que sobreviveu intacto foi a decisão de acesso, não a
//      integração.
//   2. O fluxo inteiro fica testável sem rede. O adaptador `fake` deste
//      repositório implementa o mesmo contrato em memória, então assinar,
//      renovar, falhar, reembolsar e cancelar são coisas que você executa
//      localmente, sem conta em provedor nenhum.
//
// O adaptador de produção não faz parte deste repositório. O contrato abaixo é
// a documentação dele: qualquer gateway que preencha estas funções serve.
// =============================================================================

/** Ciclos de cobrança que o produto sabe interpretar. */
export type BillingCycle = 'MONTHLY' | 'YEARLY'

export type ProviderCustomer = {
  id: string
  name?: string | null
  email?: string | null
}

export type ProviderSubscription = {
  id: string
  customerId?: string | null
  /** Valor recorrente, na moeda do plano. */
  value?: number | null
  cycle?: BillingCycle | null
  /** Situação da assinatura no provedor, já normalizada. */
  status?: 'ACTIVE' | 'INACTIVE' | 'EXPIRED' | null
  createdAt?: string | null
  /** Chave que liga a assinatura a um usuário nosso (ver externalReference). */
  externalReference?: string | null
}

export type ProviderPayment = {
  id: string
  subscriptionId?: string | null
  customerId?: string | null
  value?: number | null
  /** Vencimento, em AAAA-MM-DD. É o que define o fim do período pago. */
  dueDate?: string | null
  paidAt?: string | null
  method?: string | null
  status?: string | null
  externalReference?: string | null
}

/**
 * Evento de cobrança já normalizado. `event` usa os nomes canônicos de
 * `billing-core.ts`: é o vocabulário do produto, não o do provedor. O
 * adaptador é responsável por traduzir.
 */
export type ProviderEvent = {
  /** Identificador do evento no provedor. É a chave de idempotência. */
  id: string
  event: string
  payment?: ProviderPayment | null
  subscription?: ProviderSubscription | null
}

export type BillingProvider = {
  /** Nome gravado na coluna `provider` das tabelas de cobrança. */
  readonly name: string

  /** Falso quando falta credencial. O checkout degrada em vez de estourar. */
  isConfigured(): boolean

  createCustomer(input: {
    name: string
    email: string
    /** CPF ou CNPJ, quando o provedor exigir. Nunca é persistido aqui. */
    document?: string
    externalReference: string
  }): Promise<ProviderCustomer>

  getCustomer(customerId: string): Promise<ProviderCustomer | null>

  createSubscription(input: {
    customerId: string
    value: number
    cycle: BillingCycle
    description: string
    externalReference: string
    returnUrl: string
  }): Promise<ProviderSubscription>

  getSubscription(subscriptionId: string): Promise<ProviderSubscription | null>

  listSubscriptionPayments(subscriptionId: string): Promise<ProviderPayment[]>

  /**
   * Endereço onde o cliente paga. Separado de `createSubscription` porque
   * cobrança recorrente costuma gerar a fatura de forma assíncrona: logo depois
   * de criar a assinatura o link pode ainda não existir, e aí a resposta certa
   * é pedir para tentar de novo, não falhar o checkout.
   */
  getCheckoutUrl(subscriptionId: string): Promise<string | null>

  /**
   * Checkout hospedado, para quem compra antes de ter conta. O `externalReference`
   * volta no evento e é o que liga o pagamento ao usuário provisionado depois.
   */
  createCheckout(input: {
    externalReference: string
    value: number
    cycle: BillingCycle
    itemName: string
    itemDescription: string
    successUrl: string
    cancelUrl: string
  }): Promise<{ id: string; link: string }>

  /**
   * Autenticidade do webhook, verificada sobre a requisição crua. Deve falhar
   * fechado: sem segredo configurado, retorna falso.
   */
  verifyWebhook(req: Request, rawBody: string): boolean

  /** Traduz o corpo do webhook para o vocabulário do produto. */
  parseWebhook(body: unknown): ProviderEvent | null
}
