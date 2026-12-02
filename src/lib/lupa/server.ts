import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { rateLimit } from '@/lib/rate-limit'
import { lupaAuthCookieOptions } from './auth-cookie'

export const noStore = {'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
export function json(value: unknown, status=200, headers: Record<string,string>={}) {
  return NextResponse.json(value,{status,headers:{...noStore,...headers}})
}
export function originFor(req: Request) {
  const configured = process.env.LUPA_SITE_URL
  if(configured) return new URL(configured).origin
  const url=new URL(req.url)
  // Next may normalize req.url to localhost when the browser uses 127.0.0.1.
  // Accept only the local aliases and the actual server port in development.
  if(process.env.NODE_ENV==='development') {
    const host=req.headers.get('host')
    if(host && ['localhost','127.0.0.1'].includes(url.hostname)) {
      const local=new URL(`${url.protocol}//${host}`)
      if(['localhost','127.0.0.1'].includes(local.hostname) && local.port===url.port) return local.origin
    }
  }
  return url.origin
}
export function mutationGuard(req: NextRequest) {
  if (req.headers.get('origin') !== originFor(req) || req.headers.get('sec-fetch-site') === 'cross-site' || req.headers.get('x-lupa-request') !== '1') {
    return json({error:'Solicitação não autorizada.'},403)
  }
  if (!req.headers.get('content-type')?.startsWith('application/json')) return json({error:'Formato inválido.'},415)
  return null
}
export async function readBody(req: Request, maxBytes: number): Promise<unknown> {
  if (Number(req.headers.get('content-length')) > maxBytes) throw new Error('BODY_TOO_LARGE')
  const reader = req.body?.getReader()
  if (!reader) throw new Error('EMPTY_BODY')
  const chunks: Uint8Array[] = []
  let size=0
  while(true) {
    const {done,value}=await reader.read()
    if(done) break
    size+=value.byteLength
    if(size>maxBytes) { await reader.cancel(); throw new Error('BODY_TOO_LARGE') }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
export function throttle(req: NextRequest, key: string, limit: number, identity?:string) {
  const result=rateLimit(req,{key:`lupa-${key}`,limit,windowMs:60_000,identity})
  return result.ok ? null : json({error:'Muitas tentativas. Aguarde um minuto.'},429,{'Retry-After':String(result.retryAfter)})
}
export async function lupaClient() {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if(!url || !key) throw new Error('LUPA_NOT_CONFIGURED')
  // Never run authentication with certificate verification disabled.
  if(process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('LUPA_INSECURE_TLS')
  const jar=await cookies()
  return createServerClient(url,key,{
    global:{fetch:(input,init)=>fetch(input,{...init,signal:init?.signal ? AbortSignal.any([init.signal,AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000)})},
    cookieOptions:lupaAuthCookieOptions,
    cookies:{
      getAll:()=>jar.getAll(),
      setAll:updates=>{
        try { for(const {name,value,options} of updates) jar.set(name,value,options) }
        catch { /* Server Components cannot write cookies; Proxy persists refreshes. */ }
      },
    },
  })
}
export async function authenticated() {
  const client=await lupaClient()
  const {data:{user},error}=await client.auth.getUser()
  if(error || !user || !user.email_confirmed_at) return null
  return {client,user}
}
