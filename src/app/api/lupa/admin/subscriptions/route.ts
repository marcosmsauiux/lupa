import { NextRequest } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase'
import { billingProvider } from '@/lib/billing'
import { authenticatedLupaAdmin } from '@/lib/lupa/admin'
import { json, mutationGuard, readBody, throttle } from '@/lib/lupa/server'
import { processBillingEvent, syncSubscription } from '@/lib/lupa/subscriptions'
import { sendLupaPasswordSetupEmail } from '@/lib/lupa/account'

export const runtime = 'nodejs'
export const maxDuration = 60

// Painel de assinaturas. Tudo o que um operador precisa fazer quando a cobrança
// dá errado, sem abrir o banco: ver o histórico de eventos de uma pessoa,
// reprocessar um evento que falhou, reconciliar com o provedor, liberar ou
// bloquear acesso à mão, e reenviar o e-mail de primeiro acesso.
//
// Toda ação que muda acesso grava em `lupa_admin_audit_logs` com autor e
// motivo. Um override sem rastro é um acesso que ninguém sabe explicar depois.
const actions = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('override'),
    user_id: z.string().uuid(),
    type: z.enum(['grant', 'block']),
    reason: z.string().trim().min(3).max(500),
    ends_at: z.string().datetime().nullable(),
  }).strict(),
  z.object({ action: z.literal('sync'), subscription_id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('reprocess'), event_id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('resend_access'), user_id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('check_email_delivery'), user_id: z.string().uuid() }).strict(),
])

export async function GET(req: NextRequest) {
  const admin = await authenticatedLupaAdmin()
  if (!admin) return json({ error: 'Não autorizado.' }, 401)
  const provider = billingProvider()
  const userId = req.nextUrl.searchParams.get('user_id')

  if (userId) {
    if (!z.string().uuid().safeParse(userId).success) return json({ error: 'Usuário inválido.' }, 400)
    const [user, subscriptions, overrides, events, audit, emailDeliveries] = await Promise.all([
      supabaseAdmin.from('lupa_users').select('id,name,email,role,created_at,updated_at').eq('id', userId).maybeSingle(),
      supabaseAdmin.from('lupa_subscriptions').select('*').eq('user_id', userId).order('updated_at', { ascending: false }),
      supabaseAdmin.from('lupa_access_overrides').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
      supabaseAdmin.from('payment_events')
        .select('id,event_type,provider_event_id,status,error_message,received_at,processed_at,user_id')
        .eq('provider', provider.name).eq('user_id', userId)
        .order('received_at', { ascending: false }).limit(50),
      supabaseAdmin.from('lupa_admin_audit_logs').select('id,action,metadata,created_at,admin_user_id')
        .eq('target_user_id', userId).order('created_at', { ascending: false }).limit(30),
      supabaseAdmin.from('lupa_email_deliveries').select('id,template,status,last_error,created_at,sent_at')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
    ])
    if (user.error || !user.data) return json({ error: 'Usuário não encontrado.' }, 404)
    if (subscriptions.error || overrides.error || events.error || audit.error || emailDeliveries.error) {
      return json({ error: 'Não foi possível carregar os detalhes.' }, 503)
    }
    return json({
      user: user.data,
      subscriptions: subscriptions.data,
      overrides: overrides.data,
      events: (events.data ?? []).map(event => ({
        ...event,
        processed: event.status === 'processed',
        ignored: event.status === 'ignored',
        processing_error: event.error_message,
      })),
      audit: audit.data,
      email_deliveries: emailDeliveries.data,
    })
  }

  const [usersResult, subscriptionsResult, eventsResult, notificationsResult] = await Promise.all([
    supabaseAdmin.from('lupa_users').select('id,name,email,role,created_at').order('created_at', { ascending: false }).limit(2000),
    supabaseAdmin.from('lupa_subscriptions').select('*').order('updated_at', { ascending: false }).limit(3000),
    supabaseAdmin.from('payment_events').select('id,event_type,status,error_message,received_at,user_id', { count: 'exact' })
      .eq('provider', provider.name).order('received_at', { ascending: false }).limit(40),
    supabaseAdmin.from('notifications').select('id,title,message,type,status,created_at,metadata')
      .eq('audience', 'admin').order('created_at', { ascending: false }).limit(30),
  ])
  if (usersResult.error || subscriptionsResult.error || eventsResult.error || notificationsResult.error) {
    return json({ error: 'Não foi possível carregar as assinaturas.' }, 503)
  }

  // Uma pessoa pode ter várias assinaturas no histórico; a lista mostra a mais
  // recente de cada uma, que é a que responde "ela tem acesso agora?".
  const latest = new Map<string, Record<string, unknown>>()
  for (const subscription of subscriptionsResult.data ?? []) {
    if (!latest.has(subscription.user_id)) latest.set(subscription.user_id, subscription)
  }
  const rows = (usersResult.data ?? []).map(user => ({ ...user, subscription: latest.get(user.id) ?? null }))

  return json({
    rows,
    recent_events: (eventsResult.data ?? []).map(event => ({
      ...event,
      processed: event.status === 'processed',
      ignored: event.status === 'ignored',
      processing_error: event.error_message,
    })),
    notifications: notificationsResult.data ?? [],
    integration: {
      provider: provider.name,
      api_configured: provider.isConfigured(),
      webhook_configured: Boolean(process.env.BILLING_WEBHOOK_TOKEN),
      email_configured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM),
      event_count: eventsResult.count ?? 0,
      subscription_count: subscriptionsResult.data?.filter(row => row.provider === provider.name).length ?? 0,
    },
  })
}

export async function POST(req: NextRequest) {
  const guard = mutationGuard(req)
  if (guard) return guard
  const limited = throttle(req, 'admin-subscriptions', 30)
  if (limited) return limited
  const admin = await authenticatedLupaAdmin()
  if (!admin) return json({ error: 'Não autorizado.' }, 401)
  const parsed = actions.safeParse(await readBody(req, 16_384).catch(() => null))
  if (!parsed.success) return json({ error: 'Ação inválida.' }, 400)
  const body = parsed.data
  const provider = billingProvider()

  try {
    if (body.action === 'override') {
      if (body.ends_at && new Date(body.ends_at) <= new Date()) {
        return json({ error: 'O término precisa estar no futuro.' }, 400)
      }
      const { error } = await supabaseAdmin.from('lupa_access_overrides').insert({
        user_id: body.user_id, type: body.type, reason: body.reason,
        ends_at: body.ends_at, created_by_admin_id: admin.user.id,
      })
      if (error) throw new Error('OVERRIDE_FAILED')
      await supabaseAdmin.from('lupa_admin_audit_logs').insert({
        admin_user_id: admin.user.id, target_user_id: body.user_id,
        action: `access_override_${body.type}`, metadata: { reason: body.reason, ends_at: body.ends_at },
      })
      return json({ ok: true })
    }

    if (body.action === 'sync') {
      const local = await supabaseAdmin.from('lupa_subscriptions')
        .select('user_id,provider,provider_subscription_id').eq('id', body.subscription_id).single()
      if (local.error || local.data?.provider !== provider.name || !local.data.provider_subscription_id) {
        return json({ error: 'Esta assinatura não tem identificador no provedor ativo.' }, 400)
      }
      const subscription = await syncSubscription(String(local.data.provider_subscription_id))
      await supabaseAdmin.from('lupa_admin_audit_logs').insert({
        admin_user_id: admin.user.id, target_user_id: local.data.user_id, action: 'subscription_sync',
        metadata: { subscription_id: body.subscription_id, provider_subscription_id: local.data.provider_subscription_id },
      })
      return json({ ok: true, subscription })
    }

    if (body.action === 'resend_access') {
      const user = await supabaseAdmin.from('lupa_users').select('email').eq('id', body.user_id).single()
      if (user.error || !user.data?.email) return json({ error: 'Usuário não encontrado.' }, 404)
      await sendLupaPasswordSetupEmail(body.user_id, user.data.email)
      await supabaseAdmin.from('lupa_admin_audit_logs').insert({
        admin_user_id: admin.user.id, target_user_id: body.user_id,
        action: 'password_setup_resent', metadata: {},
      })
      return json({ ok: true })
    }

    // Diagnóstico de entrega: "o cliente diz que não recebeu" é a reclamação
    // mais comum de cobrança, e sem isto a resposta é um palpite. Devolve o
    // status do provedor de e-mail e para onde o link do e-mail aponta, nunca
    // o corpo inteiro da mensagem.
    if (body.action === 'check_email_delivery') {
      const delivery = await supabaseAdmin.from('lupa_email_deliveries')
        .select('provider_id,status,sent_at').eq('user_id', body.user_id).eq('template', 'access')
        .order('created_at', { ascending: false }).limit(1).single()
      if (delivery.error || !delivery.data?.provider_id) return json({ error: 'E-mail de acesso não encontrado.' }, 404)
      if (!process.env.RESEND_API_KEY) return json({ error: 'Provedor de e-mail não configurado.' }, 503)
      const providerResponse = await fetch(
        `https://api.resend.com/emails/${encodeURIComponent(delivery.data.provider_id)}`,
        { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(12_000) },
      )
      const payload = await providerResponse.json() as { last_event?: unknown; subject?: unknown; html?: unknown; created_at?: unknown }
      if (!providerResponse.ok) return json({ error: 'Não foi possível consultar o provedor de e-mail.' }, 503)
      const href = typeof payload.html === 'string' ? payload.html.match(/href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&') : undefined
      let target: null | { origin: string; pathname: string; parameters: string[]; type: string | null; mode: string | null } = null
      if (href) {
        try {
          const url = new URL(href)
          target = {
            origin: url.origin, pathname: url.pathname,
            parameters: [...url.searchParams.keys()],
            type: url.searchParams.get('type'), mode: url.searchParams.get('mode'),
          }
        } catch { /* link ilegível não impede o diagnóstico do resto */ }
      }
      return json({
        ok: true,
        delivery: {
          internal_status: delivery.data.status,
          sent_at: delivery.data.sent_at,
          provider_status: payload.last_event,
          subject: payload.subject,
          created_at: payload.created_at,
          target,
        },
      })
    }

    const event = await supabaseAdmin.from('payment_events').select('provider_event_id,user_id')
      .eq('id', body.event_id).eq('provider', provider.name).single()
    if (event.error || !event.data) return json({ error: 'Evento não encontrado.' }, 404)
    const result = await processBillingEvent(event.data.provider_event_id)
    await supabaseAdmin.from('lupa_admin_audit_logs').insert({
      admin_user_id: admin.user.id, target_user_id: event.data.user_id,
      action: 'billing_event_reprocessed', metadata: { event_id: body.event_id, result },
    })
    return json({ ok: result.processed, result })
  } catch (error) {
    const code = error instanceof Error ? error.message : 'ADMIN_ACTION_FAILED'
    console.error('[lupa] admin action failed', { code })
    return json({ error: 'Não foi possível concluir a ação.' }, 503)
  }
}
