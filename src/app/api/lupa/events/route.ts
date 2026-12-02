import { NextRequest } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase'
import { json, mutationGuard, readBody, throttle } from '@/lib/lupa/server'

export const runtime='nodejs'

const events=new Set(['quiz_start','quiz_answer','quiz_continue','quiz_back','quiz_finish_click','quiz_cta_click'])
const schema=z.object({
  session_id:z.string().min(8).max(120).regex(/^[A-Za-z0-9._-]+$/),
  event_type:z.string().max(40).refine(value=>events.has(value)),
  data:z.record(z.string(),z.union([z.string().max(180),z.number().finite(),z.boolean(),z.null()])).default({}),
}).strict()

export async function POST(req:NextRequest) {
  const guard=mutationGuard(req)
  if(guard)return guard
  const limited=throttle(req,'quiz-events',80)
  if(limited)return limited
  const parsed=schema.safeParse(await readBody(req,4096).catch(()=>null))
  if(!parsed.success)return json({ok:true})
  const source=parsed.data.data
  const data:Record<string,string|number>={}
  if(typeof source.scene==='string' && /^[a-z0-9_-]{1,40}$/i.test(source.scene))data.scene=source.scene
  if(Number.isInteger(source.step) && Number(source.step)>=1 && Number(source.step)<=6)data.step=Number(source.step)
  await supabaseAdmin.from('lupa_quiz_events').insert({session_id:parsed.data.session_id,event_type:parsed.data.event_type,data})
  return json({ok:true})
}
