import { after } from 'next/server'
import { billingProvider } from '@/lib/billing'
import { supabaseAdmin } from '@/lib/supabase'

export const runtime = 'nodejs'
export const maxDuration = 30

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

// Webhook de cobrança.
//
// Grava e responde. Todo o trabalho acontece depois, em `after`, por dois
// motivos: provedor que não recebe 200 rápido reenvia o evento, e um
// processamento que falha no meio não pode deixar o provedor achando que
// entregou. A linha gravada aqui é, ela mesma, a fila de retentativa.
//
// A ordem das verificações importa: sem segredo configurado, nada é aceito
// (falha fechada); token inválido não chega a ler o corpo; corpo é lido uma vez
// como texto, porque a verificação de autenticidade é sobre os bytes crus, não
// sobre o JSON já interpretado.
export async function POST(req: Request) {
  const provider = billingProvider()
  const raw = await req.text()
  if (!provider.verifyWebhook(req, raw)) {
    return Response.json({ error: 'Token inválido.' }, { status: 401, headers })
  }

  let payload: unknown
  try { payload = JSON.parse(raw) } catch {
    return Response.json({ error: 'JSON inválido.' }, { status: 400, headers })
  }

  const parsed = provider.parseWebhook(payload)
  if (!parsed) return Response.json({ ok: true, ignored: 'evento_sem_id_ou_tipo' }, { headers })

  const record = await supabaseAdmin.from('payment_events').insert({
    provider: provider.name,
    provider_event_id: parsed.id,
    event_type: parsed.event,
    payload: payload as Record<string, unknown>,
    signature_valid: true,
    status: 'received',
  })
  // 23505 é violação de unicidade: o provedor reenviou um evento que já temos.
  // Responder ok é o certo, senão ele reenvia para sempre.
  if (record.error?.code === '23505') return Response.json({ ok: true, duplicate: true }, { headers })
  if (record.error) return Response.json({ error: 'Não foi possível registrar o evento.' }, { status: 503, headers })

  const { processBillingEvent } = await import('@/lib/lupa/subscriptions')
  after(async () => { await processBillingEvent(parsed.id) })
  return Response.json({ ok: true }, { headers })
}
