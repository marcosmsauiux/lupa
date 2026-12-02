import { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { authenticatedLupaAdmin } from '@/lib/lupa/admin'
import { json, mutationGuard, readBody, throttle } from '@/lib/lupa/server'
export const runtime='nodejs'
function keyText(value:unknown){if(typeof value==='string')return value;if(Array.isArray(value))return Buffer.from(value as number[]).toString('base64url');return ''}
export async function POST(req:NextRequest){
  const guard=mutationGuard(req);if(guard)return guard
  const limited=throttle(req,'admin-push',10);if(limited)return limited
  const admin=await authenticatedLupaAdmin();if(!admin)return json({error:'Não autorizado.'},401)
  const body=await readBody(req,16_384).catch(()=>null) as {endpoint?:unknown;keys?:{p256dh?:unknown;auth?:unknown};userAgent?:unknown}|null
  const endpoint=typeof body?.endpoint==='string'?body.endpoint:'';const p256dh=keyText(body?.keys?.p256dh);const auth=keyText(body?.keys?.auth)
  if(!endpoint||!p256dh||!auth)return json({error:'Endpoint ou chaves do telefone ausentes.'},400)
  const result=await supabaseAdmin.from('lupa_push_subscriptions').upsert({user_id:admin.user.id,endpoint,p256dh,auth,user_agent:typeof body?.userAgent==='string'?body.userAgent.slice(0,2000):null,last_seen_at:new Date().toISOString()},{onConflict:'user_id,endpoint'}).select('id').single()
  if(result.error)return json({error:'Não foi possível salvar a inscrição: '+result.error.message},503)
  return json({ok:true,id:result.data.id})
}
export async function DELETE(req:NextRequest){
  const guard=mutationGuard(req);if(guard)return guard
  const admin=await authenticatedLupaAdmin();if(!admin)return json({error:'Não autorizado.'},401)
  const endpoint=req.nextUrl.searchParams.get('endpoint');if(!endpoint)return json({error:'Endpoint ausente.'},400)
  const result=await supabaseAdmin.from('lupa_push_subscriptions').delete().eq('user_id',admin.user.id).eq('endpoint',endpoint)
  if(result.error)return json({error:'Não foi possível desativar as notificações.'},503)
  return json({ok:true})
}
