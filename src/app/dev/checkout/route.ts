import { randomBytes } from 'node:crypto'
import { billingProvider, isLocalBilling } from '@/lib/billing'
import { fakeCheckoutSession, fakeEvent, type FakeOutcome } from '@/lib/billing/fake'
import { escapeHtml } from '@/lib/lupa/html'

export const runtime = 'nodejs'

// Checkout local: a tela que o provedor em memória usa no lugar de uma página
// de pagamento hospedada.
//
// Ela existe para que o ciclo inteiro de assinatura possa ser exercitado sem
// conta em gateway nenhum, e para que cada resultado incômodo (vencer,
// reembolsar, estornar, cancelar) seja um botão em vez de uma espera.
//
// Os eventos saem daqui pelo webhook real, com token real, e passam pela mesma
// deduplicação. O caminho é o de produção; só o gatilho é manual.
//
// A rota responde 404 quando o provedor ativo não é o local, então ela
// simplesmente não existe em um ambiente que cobra de verdade.
const outcomes: { key: FakeOutcome; label: string; note: string }[] = [
  { key: 'pagar', label: 'Confirmar pagamento', note: 'Libera o acesso e envia o e-mail de boas-vindas.' },
  { key: 'renovar', label: 'Renovar', note: 'Estende o período pago por mais um ciclo.' },
  { key: 'vencer', label: 'Deixar vencer', note: 'Marca pagamento em atraso e bloqueia o acesso.' },
  { key: 'reembolsar', label: 'Reembolsar', note: 'Encerra o acesso na hora, mesmo com período em aberto.' },
  { key: 'estornar', label: 'Estornar (chargeback)', note: 'Suspende o acesso enquanto a disputa corre.' },
  { key: 'cancelar', label: 'Cancelar assinatura', note: 'Mantém o acesso até o fim do período já pago.' },
]

function page(body: string, status = 200) {
  const nonce = randomBytes(18).toString('base64')
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Checkout local · Lupa</title>
<style>
:root{color-scheme:light dark}
body{margin:0;padding:32px 20px;font:16px/1.5 system-ui,sans-serif;background:#0f1512;color:#e8efe9}
main{max-width:620px;margin:auto}
h1{font-size:1.35rem;margin:0 0 4px}
.tag{display:inline-block;margin-bottom:24px;padding:3px 9px;border-radius:999px;background:#2b3a32;color:#9fd6b6;font-size:.75rem;letter-spacing:.04em;text-transform:uppercase}
.card{background:#16201b;border:1px solid #27352d;border-radius:14px;padding:20px;margin-bottom:14px}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0;font-size:.9rem}
dt{color:#8fa295}
dd{margin:0;font-family:ui-monospace,monospace;word-break:break-all}
form{display:grid;gap:10px;margin:0}
button{appearance:none;width:100%;padding:13px 16px;border:1px solid #2f4238;border-radius:10px;background:#1d2a23;color:#e8efe9;font:inherit;font-weight:600;text-align:left;cursor:pointer}
button:hover{border-color:#3f6b52;background:#223129}
button small{display:block;font-weight:400;color:#8fa295;margin-top:3px}
.ok{border-color:#2f6b4a;background:#1b3327}
p{color:#a9bbae}
a{color:#7fd6a6}
</style></head><body><main>${body}</main></body></html>`
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-${nonce}'`,
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function unavailable() {
  return page('<h1>Indisponível</h1><p>Esta tela só existe quando a cobrança está no provedor local.</p>', 404)
}

export async function GET(req: Request) {
  if (!isLocalBilling()) return unavailable()
  const url = new URL(req.url)
  const subscriptionId = url.searchParams.get('assinatura')
  const session = url.searchParams.get('sessao')
  const done = url.searchParams.get('feito')

  if (!subscriptionId && !session) {
    return page('<h1>Checkout local</h1><p>Abra esta tela pelo fluxo de assinatura do produto.</p>')
  }

  const checkout = session ? fakeCheckoutSession(session) : null
  const subscription = subscriptionId ? await billingProvider().getSubscription(subscriptionId) : null
  const value = subscription?.value ?? checkout?.value ?? null
  const cycle = subscription?.cycle ?? checkout?.cycle ?? null

  const feedback = done
    ? `<div class="card ok"><strong>Evento enviado:</strong> ${escapeHtml(done)}. O produto já reagiu; confira o acesso em <a href="/lupaapp">/lupaapp</a> ou o painel em <a href="/lupaadmin">/lupaadmin</a>.</div>`
    : ''

  const hidden = subscriptionId
    ? `<input type="hidden" name="assinatura" value="${escapeHtml(subscriptionId)}">`
    : `<input type="hidden" name="sessao" value="${escapeHtml(session!)}">`

  const buttons = outcomes.map(outcome => `<button name="resultado" value="${outcome.key}">${outcome.label}<small>${outcome.note}</small></button>`).join('')

  return page(`<span class="tag">provedor local</span>
<h1>Checkout local</h1>
<p>Nenhum dinheiro se move aqui. Cada botão emite o evento de cobrança correspondente para o webhook real do produto.</p>
${feedback}
<div class="card"><dl>
<dt>Assinatura</dt><dd>${escapeHtml(subscriptionId ?? '(criada ao confirmar)')}</dd>
<dt>Sessão</dt><dd>${escapeHtml(session ?? '-')}</dd>
<dt>Valor</dt><dd>${value === null ? '-' : `R$ ${value.toFixed(2).replace('.', ',')}`}</dd>
<dt>Ciclo</dt><dd>${escapeHtml(cycle ?? '-')}</dd>
</dl></div>
<form method="post" class="card">${hidden}${buttons}</form>`)
}

export async function POST(req: Request) {
  if (!isLocalBilling()) return unavailable()
  const form = await req.formData()
  const outcome = String(form.get('resultado') ?? '') as FakeOutcome
  const subscriptionId = form.get('assinatura') ? String(form.get('assinatura')) : null
  const session = form.get('sessao') ? String(form.get('sessao')) : null
  if (!outcomes.some(item => item.key === outcome)) {
    return page('<h1>Resultado inválido</h1>', 400)
  }

  const event = fakeEvent({ outcome, subscriptionId, session })
  if (!event) return page('<h1>Assinatura não encontrada</h1><p>Recomece o fluxo de assinatura.</p>', 404)

  // Entrega pelo webhook real, e não chamando o processador direto: é assim que
  // esta tela também testa a verificação de token e a deduplicação.
  const origin = new URL(req.url).origin
  const delivery = await fetch(`${origin}/api/webhooks/billing`, {
    method: 'POST',
    headers: event.headers,
    body: JSON.stringify(event.body),
  })
  if (!delivery.ok) {
    const detail = await delivery.text()
    return page(`<h1>O webhook recusou o evento</h1><p>HTTP ${delivery.status}</p><div class="card"><dd>${escapeHtml(detail.slice(0, 400))}</dd></div>`, 502)
  }

  const back = new URL('/dev/checkout', origin)
  if (subscriptionId) back.searchParams.set('assinatura', subscriptionId)
  if (session) back.searchParams.set('sessao', session)
  back.searchParams.set('feito', String(event.body.event))
  return Response.redirect(back, 303)
}
