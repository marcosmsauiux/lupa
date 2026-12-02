import { NextRequest } from 'next/server'
import { json, mutationGuard, readBody, throttle } from '@/lib/lupa/server'
import { MAX_STATE_BYTES, stateWriteSchema, validateState } from '@/lib/lupa/state'
import { requireActiveSubscription } from '@/lib/lupa/access'

export const runtime='nodejs'
export async function GET() {
  try {
    const gate=await requireActiveSubscription()
    if(gate.response)return gate.response
    const auth=gate.auth!
    const {data,error}=await auth.client.from('lupa_state').select('state,revision,updated_at').eq('user_id',auth.user.id).maybeSingle()
    if(error) return json({error:'Não foi possível carregar seus dados. Tente novamente.'},503)
    return json(data ?? {state:{},revision:0})
  } catch { return json({error:'Serviço temporariamente indisponível.'},503) }
}
export async function PUT(req: NextRequest) {
  const guard=mutationGuard(req)
  if(guard) return guard
  try {
    const gate=await requireActiveSubscription()
    if(gate.response)return gate.response
    const auth=gate.auth!
    // A stale tab must not write one account's state into a newly signed-in account.
    if(req.headers.get('x-lupa-user')!==auth.user.id) return json({error:'A conta mudou. Reabra a plataforma antes de continuar.'},401)
    const limited=throttle(req,'save',120,auth.user.id)
    if(limited) return limited
    let revision:number, state:ReturnType<typeof validateState>
    try { const body=stateWriteSchema.parse(await readBody(req,MAX_STATE_BYTES+4096)); revision=body.revision; state=validateState(body.state) }
    catch { return json({error:'Dados inválidos ou limite de armazenamento atingido.'},400) }
    // Initialize once; a duplicate must never reset existing data.
    const {error:initError}=await auth.client.from('lupa_state').insert({user_id:auth.user.id,state:{},revision:0})
    if(initError && initError.code!=='23505') return json({error:'Não foi possível salvar. Tente novamente.'},503)
    const {data,error}=await auth.client.from('lupa_state').update({state,revision:revision+1}).eq('user_id',auth.user.id).eq('revision',revision).select('revision,updated_at').maybeSingle()
    if(error) return json({error:'Não foi possível salvar. Tente novamente.'},503)
    if(!data) return json({error:'Há uma versão mais recente salva em outra aba ou aparelho.'},409)
    return json(data)
  } catch { return json({error:'Serviço temporariamente indisponível.'},503) }
}
