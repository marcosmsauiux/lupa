import { NextRequest } from 'next/server'
import { authenticatedLupaAdmin } from '@/lib/lupa/admin'
import { sendLupaPush } from '@/lib/lupa/push'
import { json, mutationGuard, throttle } from '@/lib/lupa/server'
export const runtime='nodejs'
export async function POST(req:NextRequest){
  const guard=mutationGuard(req);if(guard)return guard
  const limited=throttle(req,'admin-push-test',3);if(limited)return limited
  const admin=await authenticatedLupaAdmin();if(!admin)return json({error:'Não autorizado.'},401)
  const result=await sendLupaPush({title:'Teste de notificação — Assinatura Lupa',body:'Pagamento confirmado · R$ 9,97',url:'/lupaadmin',tag:`lupa-push-test-${Date.now()}`})
  if(result.skipped)return json({error:'Notificações push não configuradas.'},503)
  return json({ok:true,sent:result.sent})
}
