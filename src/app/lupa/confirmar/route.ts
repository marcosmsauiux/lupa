import { NextRequest, NextResponse } from 'next/server'
import { escapeHtml, shell } from '@/lib/lupa/html'
import { lupaClient, noStore, originFor } from '@/lib/lupa/server'

const allowedTypes=['signup','recovery','email','invite'] as const
type ConfirmationType=(typeof allowedTypes)[number]

function confirmationType(value:string|null):value is ConfirmationType {
  return allowedTypes.includes(value as ConfirmationType)
}

function redirect(req:NextRequest,path:string) {
  return NextResponse.redirect(new URL(path,originFor(req)),{status:303,headers:noStore})
}

export async function GET(req:NextRequest) {
  const query=req.nextUrl.searchParams
  const token=query.get('token_hash')
  const type=query.get('type')

  // Email security scanners and link previews can open a URL before the
  // recipient. Keep the single-use OTP intact until the person submits this
  // same-origin form deliberately.
  if(token&&confirmationType(type)) {
    const mode=query.get('mode')==='recovery'?'recovery':''
    return shell('Confirme seu acesso',`<section class="card"><h1>Crie seu acesso à Lupa</h1><p class="hint">Seu pagamento já foi confirmado. Clique abaixo para escolher sua senha e entrar na plataforma.</p><form method="post" action="/lupaapp/confirmar"><input type="hidden" name="token_hash" value="${escapeHtml(token)}"><input type="hidden" name="type" value="${escapeHtml(type)}"><input type="hidden" name="mode" value="${escapeHtml(mode)}"><button class="btn" type="submit">CRIAR MINHA SENHA</button></form><p class="where">Por segurança, este botão só funciona uma vez.</p></section>`)
  }

  const code=query.get('code')
  if(!code)return redirect(req,'/lupaapp/entrar?error=link')
  try {
    const client=await lupaClient()
    const result=await client.auth.exchangeCodeForSession(code)
    if(!result.error&&result.data.user)return redirect(req,'/lupaapp')
  } catch { /* A failed confirmation never grants access. */ }
  return redirect(req,'/lupaapp/entrar?error=link')
}

export async function POST(req:NextRequest) {
  if(req.headers.get('origin')!==originFor(req)||Number(req.headers.get('content-length'))>16_384)return redirect(req,'/lupaapp/entrar?error=link')
  try {
    const form=await req.formData()
    const token=form.get('token_hash')
    const type=form.get('type')
    const mode=form.get('mode')
    if(typeof token!=='string'||token.length>2048||typeof type!=='string'||!confirmationType(type))return redirect(req,'/lupaapp/entrar?error=link')
    const client=await lupaClient()
    const result=await client.auth.verifyOtp({token_hash:token,type})
    if(!result.error&&result.data.user) {
      const choosePassword=mode==='recovery'||type==='recovery'||type==='invite'
      return redirect(req,choosePassword?'/lupaapp/entrar?mode=password':'/lupaapp')
    }
  } catch { /* A failed confirmation never grants access. */ }
  return redirect(req,'/lupaapp/entrar?error=link')
}
