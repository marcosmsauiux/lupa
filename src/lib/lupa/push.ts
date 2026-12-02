import 'server-only'
import webpush from 'web-push'
import { supabaseAdmin } from '@/lib/supabase'

type PushMessage={title:string;body:string;url?:string;tag?:string}
let configured=false
function configure() {
  const subject=process.env.LUPA_PUSH_SUBJECT,vapidPublic=process.env.LUPA_VAPID_PUBLIC_KEY,vapidPrivate=process.env.LUPA_VAPID_PRIVATE_KEY
  if(configured)return true
  if(!subject||!vapidPublic||!vapidPrivate)return false
  webpush.setVapidDetails(subject,vapidPublic,vapidPrivate);configured=true;return true
}

export async function sendLupaPush(message:PushMessage) {
  if(!configure())return {sent:0,skipped:true}
  const admins=await supabaseAdmin.from('lupa_users').select('id').eq('role','admin')
  const adminIds=(admins.data??[]).map(row=>row.id)
  if(!adminIds.length)return {sent:0,skipped:false}
  const subscriptions=await supabaseAdmin.from('lupa_push_subscriptions').select('id,endpoint,p256dh,auth').in('user_id',adminIds)
  let sent=0
  await Promise.allSettled((subscriptions.data??[]).map(async sub=>{
    try { await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth}},JSON.stringify({title:message.title,body:message.body,url:message.url??'/lupaadmin',tag:message.tag??'lupa-finance'}));sent++ }
    catch(error) { const status=typeof error==='object'&&error&&'statusCode' in error?Number((error as {statusCode?:unknown}).statusCode):0;if(status===404||status===410)await supabaseAdmin.from('lupa_push_subscriptions').delete().eq('id',sub.id) }
  }))
  return {sent,skipped:false}
}
