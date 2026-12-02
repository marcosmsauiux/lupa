import { randomUUID } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { billingProvider } from '@/lib/billing'
import { throttle } from '@/lib/lupa/server'
import { supabaseAdmin } from '@/lib/supabase'
import { getLupaPlan } from '@/lib/lupa/plans'
import { siteUrl } from '@/lib/lupa/billing-core'

export const runtime = 'nodejs'
export const maxDuration = 30

// Compra sem conta: a pessoa vem da vitrine, paga, e a conta é criada depois,
// a partir do e-mail que o provedor registrou. O marcador gravado aqui é o que
// liga o evento de pagamento de volta a esta sessão de checkout.
//
// Falha sempre redireciona, nunca mostra erro cru: quem está nesta rota está no
// meio de uma compra.
export async function GET(req: NextRequest) {
  const limited = throttle(req, 'hosted-checkout', 10)
  if (limited) return limited

  const provider = billingProvider()
  const origin = siteUrl()
  if (!provider.isConfigured()) {
    return NextResponse.redirect(new URL('/lupaapp/obrigado?erro=indisponivel', origin), 303)
  }

  try {
    const plan = getLupaPlan(req.nextUrl.searchParams.get('plano'))
    const checkout = await provider.createCheckout({
      externalReference: `lupa-checkout:${plan.key}:${randomUUID()}`,
      value: plan.price,
      cycle: plan.cycle,
      itemName: plan.checkoutItemName,
      itemDescription: plan.checkoutDescription,
      successUrl: `${origin}/lupaapp/obrigado`,
      cancelUrl: `${origin}/conhecalupa`,
    })
    const stored = await supabaseAdmin.from('payment_events').insert({
      provider: provider.name,
      provider_event_id: `checkout-session:${checkout.id}`,
      event_type: 'CHECKOUT_SESSION_CREATED',
      status: 'processed',
      payload: { kind: 'lupa_checkout_session', plan: plan.key, checkout },
      signature_valid: true,
      processed_at: new Date().toISOString(),
    })
    if (stored.error) throw new Error('CHECKOUT_SESSION_STORE_FAILED')
    return NextResponse.redirect(new URL(checkout.link, origin), 303)
  } catch (error) {
    console.error('[lupa] hosted checkout failed', { code: error instanceof Error ? error.message : 'CHECKOUT_FAILED' })
    return NextResponse.redirect(new URL('/lupaapp/obrigado?erro=checkout', origin), 303)
  }
}
