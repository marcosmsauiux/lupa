# Cobrança

Como a assinatura funciona, e como escrever o adaptador de um provedor real.

## A fronteira

O produto não conhece gateway. Ele conhece o contrato em
`src/lib/billing/provider.ts`, e tudo o que é específico de um provedor fica
dentro de um adaptador que implementa aquelas funções.

```
produto                        contrato                 adaptador
-------                        --------                 ---------
subscriptions.ts        ->     BillingProvider    ->    fake.ts (acompanha o repo)
checkout/route.ts                                       seu-provedor.ts (fora daqui)
webhooks/billing/route.ts
cron/subscriptions/route.ts
```

Dois ganhos concretos:

1. **Trocar de provedor deixa de ser refatoração.** Este produto já passou por
   três gateways. O que sobreviveu intacto foi a decisão de acesso; o que foi
   reescrito a cada vez foi a integração. Então a integração é a parte isolada.
2. **O fluxo pago fica testável sem rede.** O provedor local implementa o mesmo
   contrato em memória, e seus eventos entram pelo webhook de verdade.

Um teste (`tests/lupa/billing.test.mjs`) procura nome de gateway dentro dos
arquivos do produto e falha se encontrar. A fronteira é verificada, não
prometida.

## O ciclo

```
assinar
  |
  v
createCustomer -> createSubscription -> getCheckoutUrl -> cliente paga
                                                              |
                                                              v
                                       webhook: grava e responde 200
                                                              |
                                                              v
                             after(): processBillingEvent(id do evento)
                                       |            |            |
                                       v            v            v
                            lupa_subscriptions  transactions   e-mail
                                                               + notificação
```

Depois, todo dia:

```
cron -> expira quem passou do período pago
     -> reprocessa evento `received` ou `failed`
     -> reconcilia assinatura em estado ruim lendo o provedor
```

## Escrevendo um adaptador

Implemente `BillingProvider`. O que o contrato espera de cada função está em
`provider.ts`; o que não é óbvio está aqui.

**`parseWebhook` traduz, e é aqui que mora o trabalho.** O produto só entende os
nomes canônicos de `billing-core.ts`:

| canônico | significa |
|---|---|
| `PAYMENT_CONFIRMED` | dinheiro confirmado, libera acesso |
| `PAYMENT_OVERDUE` | falhou ou venceu, bloqueia |
| `PAYMENT_REFUNDED` | reembolsado, corta na hora |
| `PAYMENT_CHARGEBACK` | em disputa, suspende |
| `SUBSCRIPTION_CANCELED` | encerrada, mantém o período já pago |
| `SUBSCRIPTION_PAUSED` | pausada |

Um gateway costuma ter dez nomes para estes seis estados (confirmado, recebido,
recebido em dinheiro, capturado, reprovado pelo antifraude). Mapear todos eles no
adaptador é o que mantém a regra de acesso legível. Evento que você não mapear
chega como desconhecido, e `billingStateFromEvent` devolve `null`: ele é
registrado e ignorado, nunca interpretado como mudança de acesso.

**`verifyWebhook` recebe os bytes crus.** A verificação é sobre o corpo exato que
chegou, antes de qualquer interpretação, porque reserializar JSON muda bytes e
invalida assinatura. Compare em tempo constante (`timingSafeEqual`) e falhe
fechado: sem segredo configurado, retorne `false`.

**`id` do evento é a chave de idempotência.** Devolva o identificador do evento
no provedor, estável entre reenvios. O banco tem `unique (provider,
provider_event_id)`, e é ele que barra o repetido. Se o provedor não oferecer um
id estável, derive um determinístico dos campos do evento.

**`getCheckoutUrl` separado de `createSubscription` é de propósito.** Cobrança
recorrente costuma gerar a fatura de forma assíncrona: logo depois de criar a
assinatura o link pode não existir ainda. Devolva `null` nesse caso. O produto
pede para tentar de novo, em vez de criar uma segunda assinatura para a mesma
pessoa, que é como se cobra duas vezes.

**`externalReference` é como o pagamento volta para um usuário.** Mande
`externalReference(userId)` e o provedor devolve no evento. Na volta o valor é
validado com UUID antes de virar identidade: o que chega de fora é texto.

**Documento fiscal passa e é descartado.** `createCustomer` recebe CPF ou CNPJ
quando o provedor exige. Ele é validado em `src/lib/cpf.ts`, repassado e
esquecido: não existe coluna para ele no esquema, e ele não entra em log.

Registre o adaptador em `src/lib/billing/index.ts` e aponte `BILLING_PROVIDER`
para ele. Um valor desconhecido em produção falha no boot, em vez de subir sem
cobrar ninguém.

## O provedor local

`BILLING_PROVIDER=fake`, que é o padrão. O estado vive no processo, e reiniciar o
servidor esquece as assinaturas do provedor. Isso é proposital: a verdade do
produto está no banco, e reconciliar com o provedor é exatamente o que o cron
exercita.

`/dev/checkout` é a tela de pagamento dele. Cada botão emite o evento canônico
correspondente para o webhook real, com token real, passando pela deduplicação
real. Confirmar, renovar, vencer, reembolsar, estornar e cancelar viram seis
botões, e é assim que se testa o caminho infeliz sem esperar um mês nem pedir
reembolso a um gateway.

A rota responde 404 quando o provedor ativo não é o local, então ela não existe
em um ambiente que cobra de verdade.

## Por que duas colunas de status

| coluna | significa |
|---|---|
| `billing_status` | o que o provedor diz sobre o dinheiro |
| `access_status` | o que o produto decide sobre o acesso |

Juntar as duas produz os dois erros clássicos de assinatura: cortar o acesso de
quem pagou e manter o acesso de quem foi reembolsado. Separadas, as regras de
`canAccessFromData` ficam expressáveis como função pura:

- Override manual vence tudo, nos dois sentidos.
- Fim do período pago vence status do provedor.
- Reembolso e estorno cortam na hora.

Tudo isso é testado sem banco e sem rede, porque nada ali depende de um nem de
outro.
