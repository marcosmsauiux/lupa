import { NextRequest } from 'next/server'
import { billingProvider } from '@/lib/billing'
import { isValidCpfCnpj, onlyDigits } from '@/lib/cpf'
import { createOrResumeCheckout } from '@/lib/lupa/subscriptions'
import { authenticated, json, mutationGuard, readBody, throttle } from '@/lib/lupa/server'

export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST(req: NextRequest) {
  const guard = mutationGuard(req)
  if (guard) return guard
  const limited = throttle(req, 'checkout', 6)
  if (limited) return limited
  if (!billingProvider().isConfigured()) return json({ error: 'Pagamento indisponível no momento.' }, 503)

  const auth = await authenticated()
  if (!auth) return json({ error: 'Entre novamente para continuar.' }, 401)

  const body = await readBody(req, 4096).catch(() => ({})) as { cpfCnpj?: unknown; plan?: unknown }
  const document = typeof body.cpfCnpj === 'string' ? onlyDigits(body.cpfCnpj) : ''

  try {
    const result = await createOrResumeCheckout({
      userId: auth.user.id,
      name: typeof auth.user.user_metadata?.name === 'string' ? auth.user.user_metadata.name.slice(0, 100) : 'Investidor Lupa',
      email: auth.user.email ?? '',
      // O documento é validado aqui, repassado ao provedor e descartado: ele
      // nunca é gravado no nosso banco nem aparece em log.
      document: document && isValidCpfCnpj(document) ? document : undefined,
      plan: body.plan,
    })
    return json({ ok: true, ...result })
  } catch (error) {
    const code = error instanceof Error ? error.message : 'CHECKOUT_FAILED'
    if (document && !isValidCpfCnpj(document)) {
      return json({ error: 'Informe um CPF ou CNPJ válido.', needsCpf: true }, 400)
    }
    console.error('[lupa] checkout failed', { code })
    return json({
      error: code === 'INVOICE_UNAVAILABLE'
        ? 'A cobrança está sendo preparada. Tente novamente em alguns instantes.'
        : 'Não foi possível abrir o pagamento agora. Tente novamente em instantes.',
    }, 502)
  }
}
