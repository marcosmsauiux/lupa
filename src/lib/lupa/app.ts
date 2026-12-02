import { authenticated } from './server'
import { asset, secureHeaders, shell } from './html'
import { renderLupa } from './render'
import { STATE_KEYS, validateState } from './state'
import { loadLupaVideos } from './content'
import { getLupaAccess } from './access'
import { NextResponse } from 'next/server'
import { originFor } from './server'
import { appVersion } from '@/lib/app-version'
import { lupaCommunityUrl } from './community'

export async function lupaApp(req?:Request):Promise<Response|null> {
  try {
    const auth=await authenticated()
    if(!auth)return null
    const access=await getLupaAccess(auth.user.id,auth.user)
    if(!access.allowed) {
      if(req)return NextResponse.redirect(new URL('/lupaapp/assinatura',originFor(req)),303)
      return shell(access.friendly.title,`<section class="card"><h1>${access.friendly.title}</h1><p>${access.friendly.detail}</p><a class="btn" href="/lupaapp/assinatura">Ver minha assinatura</a></section>`)
    }
    const {data,error}=await auth.client.from('lupa_state').select('state,revision').eq('user_id',auth.user.id).maybeSingle()
    if(error)throw new Error('STATE_UNAVAILABLE')
    const [original,bridge,videos]=await Promise.all([asset('original.html'),asset('bridge.js'),loadLupaVideos()])
    const name=typeof auth.user.user_metadata?.name==='string'?auth.user.user_metadata.name.slice(0,100):'Investidor'
    const {html,nonce}=renderLupa(original,bridge,{state:validateState(data?.state??{}),revision:data?.revision??0,keys:STATE_KEYS,version:appVersion(),communityUrl:lupaCommunityUrl(),user:{id:auth.user.id,email:auth.user.email!,name}},videos)
    return new Response(html,{headers:secureHeaders(nonce)})
  } catch(error) {
    console.error('[lupa] app load failed',{code:error instanceof Error?error.message:'UNKNOWN'})
    return shell('Voltamos em breve','<section class="card"><h1>Não foi possível abrir seus dados</h1><p>Seus dados não foram alterados. Tente novamente em alguns instantes.</p><a class="btn" href="/lupaapp">Tentar novamente</a></section>','',503)
  }
}
