import { NextRequest } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase'
import { authenticatedLupaAdmin } from '@/lib/lupa/admin'
import { DEFAULT_LUPA_TRACKING, loadLupaTracking, loadLupaVideos, LUPA_TOPICS } from '@/lib/lupa/content'
import { json, mutationGuard, readBody, throttle } from '@/lib/lupa/server'
import { safeMetaPixelId } from '@/lib/lupa/tracking'

export const runtime='nodejs'

const mutation=z.discriminatedUnion('action',[
  z.object({action:z.literal('add_video'),topic_index:z.number().int().min(0).max(LUPA_TOPICS.length-1),youtube_url:z.string().trim().min(1).max(300)}).strict(),
  z.object({action:z.literal('delete_video'),id:z.string().uuid()}).strict(),
  z.object({action:z.literal('save_tracking'),meta_pixel_id:z.string().trim().max(25),landing_enabled:z.boolean(),quiz_enabled:z.boolean()}).strict(),
])

function youtubeId(value:string) {
  if(/^[A-Za-z0-9_-]{11}$/.test(value))return value
  try {
    const url=new URL(value)
    if(!['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(url.hostname))return null
    const candidate=url.hostname==='youtu.be'?url.pathname.split('/')[1]:url.searchParams.get('v')||url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1]
    return candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate)?candidate:null
  } catch { return null }
}

function funnel(rows:{session_id:string;event_type:string;data:Record<string,unknown>}[]) {
  const count=(predicate:(row:typeof rows[number])=>boolean)=>new Set(rows.filter(predicate).map(row=>row.session_id)).size
  return [
    {key:'start',label:'Iniciaram',count:count(row=>row.event_type==='quiz_start')},
    ...Array.from({length:6},(_,index)=>({key:`question_${index+1}`,label:`Responderam à pergunta ${index+1}`,count:count(row=>row.event_type==='quiz_answer'&&row.data?.step===index+1)})),
    {key:'finish',label:'Foram até o final',count:count(row=>row.event_type==='quiz_finish_click')},
    {key:'offer',label:'Clicaram para conhecer a Lupa',count:count(row=>row.event_type==='quiz_cta_click')},
  ]
}

export async function GET() {
  if(!await authenticatedLupaAdmin())return json({error:'Não autorizado.'},401)
  const since=new Date(Date.now()-30*86_400_000).toISOString()
  const [videos,tracking,eventResult]=await Promise.all([
    loadLupaVideos(false),
    loadLupaTracking(),
    supabaseAdmin.from('lupa_quiz_events').select('session_id,event_type,data').gte('created_at',since),
  ])
  if(eventResult.error)return json({error:'Não foi possível carregar o funil. Aplique a migration 022_lupa_admin.sql.'},503)
  return json({topics:LUPA_TOPICS,videos,tracking,funnel:funnel((eventResult.data??[]) as {session_id:string;event_type:string;data:Record<string,unknown>}[])})
}

export async function POST(req:NextRequest) {
  const guard=mutationGuard(req)
  if(guard)return guard
  const limited=throttle(req,'admin',40)
  if(limited)return limited
  if(!await authenticatedLupaAdmin())return json({error:'Não autorizado.'},401)
  const parsed=mutation.safeParse(await readBody(req,8192).catch(()=>null))
  if(!parsed.success)return json({error:'Confira os campos informados.'},400)
  const body=parsed.data

  if(body.action==='add_video') {
    const id=youtubeId(body.youtube_url)
    if(!id)return json({error:'Informe um link válido do YouTube ou o ID de 11 caracteres.'},400)
    const topic=LUPA_TOPICS[body.topic_index]
    const {error}=await supabaseAdmin.from('lupa_videos').insert({topic_index:body.topic_index,title:topic.subject,channel:'YouTube',youtube_id:id})
    if(error)return json({error:error.code==='23505'?'Este vídeo já está neste assunto.':'Não foi possível salvar o vídeo.'},error.code==='23505'?409:503)
  } else if(body.action==='delete_video') {
    const {error}=await supabaseAdmin.from('lupa_videos').delete().eq('id',body.id)
    if(error)return json({error:'Não foi possível remover o vídeo.'},503)
  } else {
    const pixel=body.meta_pixel_id
    if(pixel && !safeMetaPixelId(pixel))return json({error:'O Meta Pixel ID deve conter somente números.'},400)
    const value={...DEFAULT_LUPA_TRACKING,meta_pixel_id:pixel,landing_enabled:body.landing_enabled,quiz_enabled:body.quiz_enabled}
    const {error}=await supabaseAdmin.from('lupa_settings').upsert({key:'tracking',value,updated_at:new Date().toISOString()},{onConflict:'key'})
    if(error)return json({error:'Não foi possível salvar o pixel.'},503)
  }
  return json({ok:true})
}
