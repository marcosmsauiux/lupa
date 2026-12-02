import type { NextRequest } from 'next/server'

interface Bucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()

const SWEEP_INTERVAL_MS = 60 * 1000
let lastSweep = 0

// Remove buckets expirados para evitar crescimento de memoria em instancia
// reutilizada (Fluid Compute). Roda no maximo uma vez por minuto.
function sweep(now: number) {
  if (now - lastSweep < SWEEP_INTERVAL_MS) return
  lastSweep = now
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

export function requestIp(req: NextRequest) {
  const forwarded = req.headers.get('x-forwarded-for') ?? ''
  return forwarded.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown'
}

export function rateLimit(
  req: NextRequest,
  opts: { key: string; limit: number; windowMs: number; identity?: string },
) {
  const now = Date.now()
  sweep(now)
  const identity = opts.identity || requestIp(req)
  const key = `${opts.key}:${identity}`
  const current = buckets.get(key)

  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + opts.windowMs })
    return { ok: true, remaining: opts.limit - 1, retryAfter: 0 }
  }

  if (current.count >= opts.limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfter: Math.ceil((current.resetAt - now) / 1000),
    }
  }

  current.count += 1
  return {
    ok: true,
    remaining: opts.limit - current.count,
    retryAfter: Math.ceil((current.resetAt - now) / 1000),
  }
}
