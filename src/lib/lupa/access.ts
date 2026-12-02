import 'server-only'
import type { User } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase'
import { isLupaAdmin } from './admin'
import { canAccessFromData, friendlyAccessStatus, type AccessStatus, type BillingStatus } from './billing-core'
import { authenticated, json } from './server'

type SubscriptionRow={
  id:string;user_id:string;billing_status:BillingStatus;access_status:AccessStatus;access_until:string|null;
  access_reason:string|null;plan_name:string|null;last_event:string|null;updated_at:string
}

export async function getLupaAccess(userId:string,user?:User) {
  if(user && isLupaAdmin(user))return {allowed:true,reason:'admin',subscription:null,override:null,friendly:friendlyAccessStatus('active')}
  const now=new Date().toISOString()
  const [overrideResult,subscriptionResult]=await Promise.all([
    supabaseAdmin.from('lupa_access_overrides').select('id,type,reason,starts_at,ends_at').eq('user_id',userId).lte('starts_at',now).or(`ends_at.is.null,ends_at.gt.${now}`).order('starts_at',{ascending:false}).limit(1).maybeSingle(),
    supabaseAdmin.from('lupa_subscriptions').select('id,user_id,billing_status,access_status,access_until,access_reason,plan_name,last_event,updated_at').eq('user_id',userId).order('updated_at',{ascending:false}).limit(1).maybeSingle(),
  ])
  if(overrideResult.error||subscriptionResult.error)throw new Error('ACCESS_UNAVAILABLE')
  const subscription=subscriptionResult.data as SubscriptionRow|null
  const override=overrideResult.data as {id:string;type:'grant'|'block';reason:string;starts_at:string;ends_at:string|null}|null
  const decision=canAccessFromData({override,subscription})
  return {...decision,subscription,override,friendly:friendlyAccessStatus(decision.reason,subscription?.billing_status,subscription?.access_until)}
}

export async function requireActiveSubscription() {
  const auth=await authenticated()
  if(!auth)return {response:json({error:'Entre na sua conta.',code:'AUTH_REQUIRED'},401),auth:null,access:null}
  try {
    const access=await getLupaAccess(auth.user.id,auth.user)
    if(!access.allowed)return {response:json({error:'Seu acesso à Lupa não está ativo.',code:'SUBSCRIPTION_REQUIRED',status:access.friendly},403),auth,access}
    return {response:null,auth,access}
  } catch {
    return {response:json({error:'Não foi possível verificar sua assinatura.',code:'ACCESS_UNAVAILABLE'},503),auth,access:null}
  }
}
