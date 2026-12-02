import 'server-only'
import { supabaseAdmin } from '@/lib/supabase'

export const LUPA_TOPICS = [
  ['Fundamentos','O que é a bolsa de valores'],
  ['Fundamentos','O que significam os tickers'],
  ['Fundamentos','O que é a B3'],
  ['Fundamentos','Como abrir conta na corretora'],
  ['Fundamentos','Taxas ao investir'],
  ['Fundamentos','Imposto de renda para investidores'],
  ['Fundamentos','O poder dos juros compostos'],
  ['Renda fixa','Renda fixa para iniciantes'],
  ['Renda fixa','Tesouro Direto do zero'],
  ['Renda fixa','CDB, LCI, LCA e o FGC'],
  ['Renda fixa','Como a taxa muda o retorno'],
  ['Renda fixa','O que é o FGC'],
  ['Renda fixa','Marcação a mercado explicada'],
  ['Renda fixa','Liquidez e prazo de resgate'],
  ['Renda fixa','Renda fixa x inflação'],
  ['Fundos imobiliários','O que é um FII'],
  ['Fundos imobiliários','FII de tijolo x papel'],
  ['Fundos imobiliários','Fiagro: o que é'],
  ['Fundos imobiliários','Vacância e inadimplência'],
  ['Fundos imobiliários','P/VP no FII'],
  ['Fundos imobiliários','Dividend yield de FII'],
  ['Fundos imobiliários','Como ler o relatório gerencial'],
  ['Fundos imobiliários','FOF: fundo de fundos'],
  ['Ações','O que é uma ação'],
  ['Ações','P/L: preço sobre lucro'],
  ['Ações','Dividend yield sem armadilha'],
  ['Ações','ROE e margens'],
  ['Ações','Dívida líquida / EBITDA'],
  ['Ações','Dividendos e payout'],
  ['Ações','Ação de valor x crescimento'],
  ['Ações','Setores da bolsa'],
  ['Estratégia','Montar carteira do zero'],
  ['Estratégia','Renda fixa x variável'],
  ['Estratégia','Diversificação na prática'],
  ['Estratégia','Reinvestir proventos'],
  ['Estratégia','Rebalanceamento de carteira'],
  ['Estratégia','Erros mais comuns do iniciante'],
].map(([category,subject],index)=>({index,category,subject}))

export type LupaVideo = {
  id:string
  topic_index:number
  title:string
  channel:string
  youtube_id:string
  sort_order:number
  is_active:boolean
}

export type LupaTracking = {
  meta_pixel_id:string
  landing_enabled:boolean
  quiz_enabled:boolean
}

export const DEFAULT_LUPA_TRACKING:LupaTracking={meta_pixel_id:'',landing_enabled:true,quiz_enabled:true}

export async function loadLupaVideos(activeOnly=true):Promise<LupaVideo[]> {
  let query=supabaseAdmin.from('lupa_videos').select('id,topic_index,title,channel,youtube_id,sort_order,is_active').order('topic_index').order('sort_order').order('created_at')
  if(activeOnly) query=query.eq('is_active',true)
  const {data,error}=await query
  if(error) {
    console.error('[lupa] videos unavailable',{code:error.code})
    return []
  }
  return (data??[]) as LupaVideo[]
}

export async function loadLupaTracking():Promise<LupaTracking> {
  const {data,error}=await supabaseAdmin.from('lupa_settings').select('value').eq('key','tracking').maybeSingle()
  if(error) {
    console.error('[lupa] tracking unavailable',{code:error.code})
    return DEFAULT_LUPA_TRACKING
  }
  const value=(data?.value??{}) as Partial<LupaTracking>
  return {
    meta_pixel_id:typeof value.meta_pixel_id==='string'?value.meta_pixel_id:'',
    landing_enabled:value.landing_enabled!==false,
    quiz_enabled:value.quiz_enabled!==false,
  }
}
