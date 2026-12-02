import { supabaseAdmin } from '@/lib/supabase'
import { billingProvider } from '@/lib/billing'
import { processBillingEvent, syncSubscription } from '@/lib/lupa/subscriptions'
import { sendLupaBillingEmail } from '@/lib/lupa/account'

export const runtime = 'nodejs'
export const maxDuration = 60

// Rotina diária de assinaturas. Faz três coisas, nesta ordem:
//
//   1. Expira quem passou do fim do período pago. Sem isto o acesso só cairia
//      quando o provedor mandasse algum evento, e cancelamento silencioso não
//      gera evento nenhum.
//   2. Reprocessa evento que falhou ou ficou parado. É a retentativa da fila.
//   3. Reconcilia assinatura em estado ruim lendo o provedor, para o caso de
//      webhook perdido.
//
// A rota se protege sozinha por `CRON_SECRET` e fica fora do proxy: ela não tem
// sessão de usuário, e tratá-la como página autenticada a derrubaria.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return Response.json({ error: 'Não autorizado.' }, { status: 401 })
  }

  const provider = billingProvider()
  const now = new Date().toISOString()
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString()

  const expired = await supabaseAdmin.from('lupa_subscriptions')
    .select('id,user_id,access_until')
    .lt('access_until', now).neq('access_status', 'blocked').limit(500)
  if (expired.error) return Response.json({ error: 'Falha ao consultar expirações.' }, { status: 503 })

  const ids = (expired.data ?? []).map(row => row.id)
  if (ids.length) {
    await supabaseAdmin.from('lupa_subscriptions').update({
      access_status: 'blocked', billing_status: 'expired', access_reason: 'period_expired',
      last_event: 'period_expired', last_event_at: now,
    }).in('id', ids)

    const users = await supabaseAdmin.from('lupa_users').select('id,email')
      .in('id', expired.data!.map(row => row.user_id))
    const emails = new Map((users.data ?? []).map(user => [user.id, user.email]))
    // `allSettled`: um e-mail que falha não pode impedir a expiração dos outros.
    await Promise.allSettled(expired.data!.map(row => sendLupaBillingEmail(
      row.user_id,
      emails.get(row.user_id) ?? '',
      'expired',
      `expired:${row.id}:${row.access_until}`,
      'Seu acesso à Lupa terminou',
      '<p>O período contratado da sua assinatura chegou ao fim. Regularize sua assinatura para voltar a acessar a Lupa.</p>',
    )))
  }

  const pending = await supabaseAdmin.from('payment_events').select('provider_event_id')
    .eq('provider', provider.name).in('status', ['received', 'failed'])
    .order('received_at', { ascending: true }).limit(50)
  const retries = await Promise.allSettled(
    (pending.data ?? []).map(row => processBillingEvent(row.provider_event_id)),
  )

  const problematic = await supabaseAdmin.from('lupa_subscriptions').select('provider_subscription_id')
    .eq('provider', provider.name)
    .in('billing_status', ['past_due', 'paused', 'canceled', 'unknown', 'inactive'])
    .not('provider_subscription_id', 'is', null)
    .or(`last_event_at.is.null,last_event_at.lt.${dayAgo}`)
    .limit(25)
  const syncs = await Promise.allSettled(
    (problematic.data ?? []).map(row => syncSubscription(String(row.provider_subscription_id))),
  )

  return Response.json({ ok: true, expired: ids.length, retried: retries.length, reconciled: syncs.length })
}
