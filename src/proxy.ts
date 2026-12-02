import { createServerClient } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'
import { lupaAuthCookieOptions } from '@/lib/lupa/auth-cookie'

// Renova a sessão antes que uma página Server Component tente renderizar.
//
// Isso importa especialmente no PWA instalado no iOS: só o proxy consegue
// persistir os cookies renovados na resposta da navegação. Um Server Component
// não pode escrever cookie, então sem esta etapa a sessão expira em uso normal
// e o aplicativo instalado cai na tela de login sem motivo aparente.
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (pathname === '/lupaapp' || pathname === '/lupaadmin') return refreshLupaSession(request)
  return NextResponse.next()
}

async function refreshLupaSession(request: NextRequest) {
  let response = NextResponse.next({ request })
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return response
  const supabase = createServerClient(url, key, {
    cookieOptions: lupaAuthCookieOptions,
    cookies: {
      getAll() { return request.cookies.getAll() },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
      },
    },
  })
  // A página trata tanto o caso de não haver sessão quanto a falha transitória.
  try { await supabase.auth.getUser() } catch { /* intencional */ }
  return response
}

export const config = {
  matcher: ['/lupaapp', '/lupaadmin'],
}
