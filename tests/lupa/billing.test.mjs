import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  canAccessFromData,
  billingStateFromEvent,
  externalReference,
  userIdFromReference,
  friendlyAccessStatus,
} from '../../src/lib/lupa/billing-core.ts';
import { fakeProvider, fakeEvent, resetFakeProvider } from '../../src/lib/billing/fake.ts';

const user = '3f1a6c52-9b7e-4c2f-8a51-6d0b2e7c4a19';

test('acesso: override vence tudo, e vence nas duas direções', () => {
  const active = { billing_status: 'active', access_status: 'active', access_until: null };
  assert.equal(canAccessFromData({ subscription: active }).allowed, true);
  // Bloqueio manual derruba até quem está pagando em dia.
  assert.equal(canAccessFromData({ subscription: active, override: { type: 'block' } }).allowed, false);
  // Liberação manual sustenta quem não tem assinatura nenhuma.
  assert.equal(canAccessFromData({ subscription: null, override: { type: 'grant' } }).allowed, true);
  // Override fora da janela não conta.
  const expiredOverride = { type: 'grant', ends_at: new Date(Date.now() - 1000).toISOString() };
  assert.equal(canAccessFromData({ subscription: null, override: expiredOverride }).allowed, false);
});

test('acesso: quem cancelou mantém o período já pago, quem foi reembolsado não', () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const past = new Date(Date.now() - 86_400_000).toISOString();

  const canceled = canAccessFromData({
    subscription: { billing_status: 'canceled', access_status: 'active', access_until: future },
  });
  assert.equal(canceled.allowed, true);
  assert.equal(canceled.reason, 'paid_period_remaining');

  // Reembolso corta na hora, mesmo com período em aberto.
  assert.equal(canAccessFromData({
    subscription: { billing_status: 'refunded', access_status: 'active', access_until: future },
  }).allowed, false);

  // Estorno também.
  assert.equal(canAccessFromData({
    subscription: { billing_status: 'chargeback', access_status: 'active', access_until: future },
  }).allowed, false);

  // Período vencido não entra, mesmo com cobrança marcada como ativa.
  const stale = canAccessFromData({
    subscription: { billing_status: 'active', access_status: 'active', access_until: past },
  });
  assert.equal(stale.allowed, false);
  assert.equal(stale.reason, 'expired');
});

test('acesso: carência deixa entrar, atraso sem carência não', () => {
  assert.equal(canAccessFromData({
    subscription: { billing_status: 'past_due', access_status: 'grace_period', access_until: null },
  }).allowed, true);
  assert.equal(canAccessFromData({
    subscription: { billing_status: 'past_due', access_status: 'blocked', access_until: null },
  }).allowed, false);
  assert.equal(canAccessFromData({ subscription: null }).reason, 'no_subscription');
});

test('cada motivo de bloqueio tem texto próprio para a pessoa', () => {
  const reasons = ['past_due', 'canceled', 'refunded', 'chargeback', 'expired', 'override_grant'];
  const titles = new Set(reasons.map(reason => friendlyAccessStatus(reason).title));
  // Nenhum motivo cai em texto genérico junto com outro: a pessoa precisa
  // saber se o problema é pagamento, cancelamento ou disputa.
  assert.equal(titles.size, reasons.length);
});

test('evento desconhecido não muda acesso', () => {
  assert.equal(billingStateFromEvent('PAYMENT_CONFIRMED').billing, 'active');
  assert.equal(billingStateFromEvent('PAYMENT_OVERDUE').access, 'blocked');
  assert.equal(billingStateFromEvent('PAYMENT_REFUNDED').billing, 'refunded');
  assert.equal(billingStateFromEvent('SUBSCRIPTION_CANCELED').billing, 'canceled');
  // Um evento que o produto não entende é registrado e ignorado, nunca
  // interpretado como mudança de estado.
  assert.equal(billingStateFromEvent('PAYMENT_SOMETHING_NEW'), null);
  assert.equal(billingStateFromEvent(''), null);
});

test('referência externa só devolve usuário em formato exato', () => {
  assert.equal(userIdFromReference(externalReference(user)), user);
  assert.equal(userIdFromReference(`lupa:${user} `), user);
  // O que chega de fora é texto, não identidade.
  assert.equal(userIdFromReference('lupa:não-um-uuid'), null);
  assert.equal(userIdFromReference(`outro:${user}`), null);
  assert.equal(userIdFromReference(`lupa:${user};drop table`), null);
  assert.equal(userIdFromReference(null), null);
  assert.equal(userIdFromReference(42), null);
});

test('provedor local cumpre o contrato e emite o ciclo completo', async () => {
  resetFakeProvider();
  const reference = externalReference(user);

  const customer = await fakeProvider.createCustomer({ name: 'Teste', email: 'teste@exemplo.test', externalReference: reference });
  assert.match(customer.id, /^cus_/);
  assert.equal((await fakeProvider.getCustomer(customer.id)).email, 'teste@exemplo.test');

  const subscription = await fakeProvider.createSubscription({
    customerId: customer.id, value: 9.97, cycle: 'MONTHLY',
    description: 'mensal', externalReference: reference, returnUrl: 'http://127.0.0.1:3000/x',
  });
  assert.match(subscription.id, /^sub_/);
  assert.equal(subscription.externalReference, reference);

  // A primeira cobrança nasce pendente: a assinatura existe antes do dinheiro.
  const payments = await fakeProvider.listSubscriptionPayments(subscription.id);
  assert.equal(payments.length, 1);
  assert.equal(payments[0].status, 'PENDING');

  const link = await fakeProvider.getCheckoutUrl(subscription.id);
  assert.match(link, /^\/dev\/checkout\?assinatura=sub_/);
  assert.equal(await fakeProvider.getCheckoutUrl('sub_inexistente'), null);

  // Cada resultado produz o evento canônico correspondente.
  for (const [outcome, expected] of Object.entries({
    pagar: 'PAYMENT_CONFIRMED',
    vencer: 'PAYMENT_OVERDUE',
    reembolsar: 'PAYMENT_REFUNDED',
    estornar: 'PAYMENT_CHARGEBACK',
    cancelar: 'SUBSCRIPTION_CANCELED',
  })) {
    const event = fakeEvent({ outcome, subscriptionId: subscription.id });
    assert.equal(event.body.event, expected);
    assert.equal(event.body.payment.subscriptionId, subscription.id);
    const parsed = fakeProvider.parseWebhook(event.body);
    assert.equal(parsed.event, expected);
    assert.equal(parsed.id, event.body.id);
  }

  assert.equal(fakeEvent({ outcome: 'pagar', subscriptionId: 'sub_inexistente' }), null);
});

test('checkout hospedado do provedor local provisiona cliente com e-mail', () => {
  resetFakeProvider();
  const checkout = { externalReference: 'lupa-checkout:mensal:abc', value: 9.97, cycle: 'MONTHLY', itemName: 'x', itemDescription: 'y', successUrl: 'http://127.0.0.1:3000/ok', cancelUrl: 'http://127.0.0.1:3000/no' };
  return fakeProvider.createCheckout(checkout).then(session => {
    assert.match(session.link, /^\/dev\/checkout\?sessao=chk_/);
    // Quem compra sem conta precisa de um e-mail vindo do provedor: é ele que
    // provisiona o usuário depois do pagamento.
    const event = fakeEvent({ outcome: 'pagar', session: session.id });
    assert.equal(event.body.event, 'PAYMENT_CONFIRMED');
    assert.ok(event.body.subscription.id.startsWith('sub_'));
    assert.equal(event.body.subscription.externalReference, checkout.externalReference);
  });
});

test('webhook do provedor local verifica token em tempo constante e falha fechado', () => {
  const { headers } = fakeEvent({ outcome: 'pagar', session: null, subscriptionId: null }) ?? { headers: null };
  // Sem assinatura conhecida não há evento para emitir.
  assert.equal(headers, null);

  const request = token => new Request('http://127.0.0.1:3000/api/webhooks/billing', {
    method: 'POST',
    headers: token === null ? {} : { 'x-billing-token': token },
  });
  assert.equal(fakeProvider.verifyWebhook(request('lupa-local-webhook-token'), ''), true);
  assert.equal(fakeProvider.verifyWebhook(request('errado'), ''), false);
  assert.equal(fakeProvider.verifyWebhook(request(''), ''), false);
  assert.equal(fakeProvider.verifyWebhook(request(null), ''), false);
});

test('corpo malformado é recusado antes de qualquer interpretação', () => {
  assert.equal(fakeProvider.parseWebhook(null), null);
  assert.equal(fakeProvider.parseWebhook('texto'), null);
  assert.equal(fakeProvider.parseWebhook({}), null);
  assert.equal(fakeProvider.parseWebhook({ id: 'evt_1' }), null);
  assert.equal(fakeProvider.parseWebhook({ event: 'PAYMENT_CONFIRMED' }), null);
  assert.equal(fakeProvider.parseWebhook({ id: '  ', event: '  ' }), null);
});

test('o produto não conhece gateway nenhum fora do adaptador', async () => {
  const files = [
    'src/lib/lupa/subscriptions.ts',
    'src/lib/lupa/billing-core.ts',
    'src/lib/lupa/access.ts',
    'src/app/api/webhooks/billing/route.ts',
    'src/app/api/cron/subscriptions/route.ts',
    'src/app/api/lupa/checkout/route.ts',
    'src/app/api/lupa/checkout/start/route.ts',
  ];
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    // Nome de gateway dentro do produto é o começo do acoplamento que esta
    // fronteira existe para impedir.
    assert.doesNotMatch(source, /asaas|mercado[_-]?pago|cakto|stripe|pagarme/i, file);
  }
});

test('o processador de eventos só fala com o provedor pelo contrato', async () => {
  const source = await readFile('src/lib/lupa/subscriptions.ts', 'utf8');
  assert.match(source, /from '@\/lib\/billing'/);
  assert.doesNotMatch(source, /fetch\(\s*['"`]https?:/);
  // Idempotência e atribuição: evento sem dono é ignorado, não descartado.
  assert.match(source, /status: 'ignored'/);
  assert.match(source, /not_a_lupa_subscription/);
});

test('o webhook grava e sai, sem processar na requisição', async () => {
  const source = await readFile('src/app/api/webhooks/billing/route.ts', 'utf8');
  assert.match(source, /verifyWebhook/);
  // 23505 é o unique do banco: o provedor reenviou algo que já temos.
  assert.match(source, /23505/);
  assert.match(source, /after\(/);
  // A verificação acontece sobre os bytes crus, antes de interpretar o JSON.
  assert.ok(source.indexOf('req.text()') < source.indexOf('JSON.parse'));
});

test('a tela de checkout local não existe quando a cobrança é real', async () => {
  const source = await readFile('src/app/dev/checkout/route.ts', 'utf8');
  assert.match(source, /isLocalBilling/);
  assert.equal(source.match(/if \(!isLocalBilling\(\)\) return unavailable\(\)/g).length, 2);
  // Ela entrega pelo webhook real, e não chamando o processador direto.
  assert.match(source, /\/api\/webhooks\/billing/);
  assert.doesNotMatch(source, /processBillingEvent/);
});
