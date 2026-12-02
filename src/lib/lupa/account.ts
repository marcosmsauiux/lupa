import 'server-only'
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase'
import { lupaConfirmationLink, siteUrl } from './billing-core'

function normalizeEmail(value:string|null|undefined) { return value?.trim().toLowerCase()??'' }
function htmlEscape(value:string) { return value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!)) }
function accessEmail(link:string,firstAccess=true) {
  const safe=htmlEscape(link)
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#17332d"><h1>Bem-vindo à Lupa</h1><p>Seu pagamento foi confirmado e sua nova conta já está pronta.</p><p style="margin:28px 0"><a href="${safe}" style="display:inline-block;padding:14px 20px;border-radius:10px;background:#12885d;color:#fff;text-decoration:none;font-weight:700">${firstAccess?'CRIAR MINHA SENHA':'ACESSAR MINHA CONTA'}</a></p><p>Use o mesmo e-mail informado durante a compra.</p>${firstAccess?'<p>Ao abrir o link, escolha sua própria senha para concluir seu primeiro acesso à plataforma.</p>':''}<p style="color:#66727f;font-size:13px">Se o botão não abrir, copie e cole este endereço:<br><a href="${safe}">${safe}</a></p></div>`
}

export async function ensureLupaUser(email:string,name:string,provision=true) {
  const normalized=normalizeEmail(email)
  const found=await supabaseAdmin.rpc('lupa_find_auth_user_by_email',{p_email:normalized})
  if(found.error)throw new Error('USER_LOOKUP_FAILED')
  let userId=typeof found.data==='string'?found.data:null,activationLink:string|null=null,created=false
  if(!userId) {
    if(!provision)throw new Error('USER_NOT_FOUND_FOR_BILLING_EVENT')
    const generated=await supabaseAdmin.auth.admin.generateLink({type:'invite',email:normalized,options:{data:{name}}})
    if(generated.error||!generated.data.user||!generated.data.properties.hashed_token)throw new Error('USER_PROVISION_FAILED')
    userId=generated.data.user.id;activationLink=lupaConfirmationLink(siteUrl(),generated.data.properties.hashed_token,'invite');created=true
  } else {
    const existing=await supabaseAdmin.auth.admin.getUserById(userId)
    if(existing.error)throw new Error('USER_STATUS_LOOKUP_FAILED')
    if(!existing.data.user.email_confirmed_at) {
      const generated=await supabaseAdmin.auth.admin.generateLink({type:'recovery',email:normalized})
      if(generated.error||!generated.data.properties.hashed_token)throw new Error('USER_ACTIVATION_LINK_FAILED')
      activationLink=lupaConfirmationLink(siteUrl(),generated.data.properties.hashed_token,'recovery')
    }
  }
  const profile=await supabaseAdmin.from('lupa_users').upsert({id:userId,name:name.slice(0,160),email:normalized,email_normalized:normalized,auth_provider:'email'},{onConflict:'id'})
  if(profile.error)throw new Error('USER_PROFILE_FAILED')
  return {userId,activationLink,created,email:normalized}
}

export async function sendLupaBillingEmail(userId:string,email:string,template:string,dedupeKey:string,subject:string,html:string) {
  const claim=await supabaseAdmin.from('lupa_email_deliveries').insert({user_id:userId,template,dedupe_key:dedupeKey})
  if(claim.error?.code==='23505') {
    const existing=await supabaseAdmin.from('lupa_email_deliveries').select('id,status').eq('dedupe_key',dedupeKey).single()
    if(existing.error)throw new Error('EMAIL_CLAIM_LOOKUP_FAILED')
    if(existing.data.status==='sent')return true
    if(existing.data.status==='pending')return false
    const retry=await supabaseAdmin.from('lupa_email_deliveries').update({status:'pending',last_error:null,provider_id:null,sent_at:null}).eq('id',existing.data.id).eq('status','failed').select('id').maybeSingle()
    if(retry.error)throw new Error('EMAIL_RETRY_CLAIM_FAILED')
    if(!retry.data)return false
  } else if(claim.error)throw new Error('EMAIL_CLAIM_FAILED')
  const key=process.env.RESEND_API_KEY,from=process.env.RESEND_FROM
  if(!key||!from){await supabaseAdmin.from('lupa_email_deliveries').update({status:'failed',last_error:'email_not_configured'}).eq('dedupe_key',dedupeKey);return false}
  try {
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({from,to:email,subject,html}),signal:AbortSignal.timeout(12_000)})
    const body=await response.json() as {id?:unknown}
    if(!response.ok)throw new Error(`provider_${response.status}`)
    await supabaseAdmin.from('lupa_email_deliveries').update({status:'sent',provider_id:typeof body.id==='string'?body.id:null,sent_at:new Date().toISOString()}).eq('dedupe_key',dedupeKey)
    return true
  } catch(error) { await supabaseAdmin.from('lupa_email_deliveries').update({status:'failed',last_error:error instanceof Error?error.message.slice(0,300):'provider_error'}).eq('dedupe_key',dedupeKey);return false }
}

export async function sendLupaPasswordSetupEmail(userId:string,email:string,dedupeKey=`access-manual:${userId}:${randomUUID()}`) {
  const generated=await supabaseAdmin.auth.admin.generateLink({type:'recovery',email:normalizeEmail(email)})
  if(generated.error||!generated.data.properties.hashed_token)throw new Error('USER_ACTIVATION_LINK_FAILED')
  const link=lupaConfirmationLink(siteUrl(),generated.data.properties.hashed_token,'recovery')
  const sent=await sendLupaBillingEmail(userId,email,'access',dedupeKey,'Bem-vindo à Lupa — crie sua senha',accessEmail(link,true))
  if(!sent)throw new Error('ACCESS_EMAIL_FAILED')
}
