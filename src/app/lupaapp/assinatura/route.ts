import { NextRequest, NextResponse } from 'next/server'
import { getLupaAccess } from '@/lib/lupa/access'
import { authenticated, originFor } from '@/lib/lupa/server'
import { escapeHtml, shell } from '@/lib/lupa/html'
import { getLupaPlan } from '@/lib/lupa/plans'
import { isLocalBilling } from '@/lib/billing'

export const runtime = 'nodejs'

function money(value: number) {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

// Página de assinatura. Dois caminhos, e a diferença entre eles não é cosmética:
//
//   Com sessão      POST /api/lupa/checkout, que retoma a assinatura existente
//                   em vez de criar outra. É o caminho de quem fechou o
//                   checkout e voltou, e é o que evita cobrar duas vezes.
//   Sem sessão      checkout hospedado, que cria a conta depois do pagamento a
//                   partir do e-mail registrado no provedor.
//
// Quem já tem acesso nunca vê esta página: é redirecionado para o aplicativo.
export async function GET(req: NextRequest) {
  let auth: Awaited<ReturnType<typeof authenticated>> = null
  try { auth = await authenticated() } catch { auth = null }
  if (auth) {
    try {
      const access = await getLupaAccess(auth.user.id, auth.user)
      if (access.allowed) return NextResponse.redirect(new URL('/lupaapp', originFor(req)), 303)
    } catch { /* indisponibilidade na leitura cai no checkout, não em erro */ }
  }

  const plan = getLupaPlan(req.nextUrl.searchParams.get('plano'))
  const monthly = getLupaPlan('mensal')
  const yearly = getLupaPlan('anual')
  const signedIn = Boolean(auth)
  const priceLabel = plan.key === 'anual' ? `R$ ${money(plan.price)} por ano` : `R$ ${money(plan.price)} por mês`
  const defaultName = auth && typeof auth.user.user_metadata?.name === 'string' ? auth.user.user_metadata.name.slice(0, 100) : ''

  const localNote = isLocalBilling()
    ? '<p class="where"><b>Cobrança local:</b> este ambiente usa o provedor de simulação. Nenhum valor é cobrado, e o pagamento é confirmado por um botão na tela de checkout.</p>'
    : ''

  // Com sessão, o documento é pedido aqui porque assinatura recorrente costuma
  // exigir identificação fiscal. Ele é validado no servidor, repassado ao
  // provedor e descartado: nunca é gravado no nosso banco.
  const signedInBlock = signedIn ? `
    <div style="padding:16px;border:1px solid var(--line);border-radius:12px;margin:20px 0">
      <h2 style="margin-top:0">Assinar agora</h2>
      <p>Renovação ${plan.key === 'anual' ? 'anual' : 'mensal'} automática. Os dados de pagamento são preenchidos no ambiente do provedor.</p>
      <form id="checkoutForm">
        <div class="field"><label for="holder">Nome do titular</label><input id="holder" autocomplete="name" maxlength="100" value="${escapeHtml(defaultName)}"></div>
        <div class="field"><label for="cpfCnpj">CPF ou CNPJ</label><input id="cpfCnpj" inputmode="numeric" autocomplete="off" maxlength="18" required><p class="where">Enviado ao provedor de pagamento e não armazenado pela Lupa.</p></div>
        <p id="checkoutMessage" class="where" role="status" aria-live="polite"></p>
        <button class="btn" id="checkoutButton" type="submit">ASSINAR — ${priceLabel.toUpperCase()}</button>
      </form>
    </div>` : `
    <div style="padding:16px;border:1px solid var(--line);border-radius:12px;margin:20px 0">
      <h2 style="margin-top:0">Assinar agora</h2>
      <p>O pagamento acontece no ambiente do provedor. Depois da confirmação, enviamos ao e-mail da compra o link para você criar sua senha.</p>
      <a class="btn" href="/api/lupa/checkout/start?plano=${plan.key}">ASSINAR — ${priceLabel.toUpperCase()}</a>
    </div>`

  const form = `<section class="card" id="paymentCard">
    <p class="where" style="color:var(--accent);font-weight:700">ASSINATURA LUPA</p>
    <h1>Escolha seu plano</h1>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:18px 0 24px">
      <a class="btn ${plan.key === 'mensal' ? '' : 'ghost'}" href="/lupaapp/assinatura?plano=mensal">Mensal · R$ ${money(monthly.price)}</a>
      <a class="btn ${plan.key === 'anual' ? '' : 'ghost'}" href="/lupaapp/assinatura?plano=anual">Anual · R$ ${money(yearly.price)}</a>
    </div>
    <p><b>${plan.name}</b>, ${priceLabel}. O acesso é liberado assim que o pagamento é confirmado.</p>
    ${plan.key === 'anual' ? `<p class="where">O plano anual equivale a R$ ${money(yearly.price / 12)} por mês e renova uma vez por ano.</p>` : ''}
    ${localNote}
    ${signedInBlock}
    <a class="btn ghost" href="/conhecalupa#planos">Voltar para a oferta</a>
  </section>`

  const script = signedIn ? `
    const form = document.getElementById('checkoutForm');
    const documentInput = document.getElementById('cpfCnpj');
    const holderInput = document.getElementById('holder');
    const button = document.getElementById('checkoutButton');
    const message = document.getElementById('checkoutMessage');
    documentInput.addEventListener('input', () => {
      const value = documentInput.value.replace(/\\D/g, '').slice(0, 14);
      documentInput.value = value.length <= 11
        ? value.replace(/(\\d{3})(\\d)/, '$1.$2').replace(/(\\d{3})(\\d)/, '$1.$2').replace(/(\\d{3})(\\d{1,2})$/, '$1-$2')
        : value.replace(/(\\d{2})(\\d)/, '$1.$2').replace(/(\\d{3})(\\d)/, '$1.$2').replace(/(\\d{3})(\\d)/, '$1/$2').replace(/(\\d{4})(\\d{1,2})$/, '$1-$2');
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      button.disabled = true; button.textContent = 'ABRINDO PAGAMENTO…'; message.textContent = '';
      try {
        const response = await fetch('/api/lupa/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Lupa-Request': '1' },
          body: JSON.stringify({ cpfCnpj: documentInput.value, name: holderInput.value, plan: '${plan.key}' })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Não foi possível abrir o pagamento.');
        if (data.alreadyActive) { location.href = '/lupaapp'; return; }
        if (!data.checkoutUrl) throw new Error('O provedor não devolveu o endereço de pagamento.');
        location.href = data.checkoutUrl;
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : 'Não foi possível abrir o pagamento.';
        button.disabled = false; button.textContent = 'ASSINAR — ${priceLabel.toUpperCase()}';
      }
    });
  ` : ''

  return shell('Assinatura', form, script)
}
