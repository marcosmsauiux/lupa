import { NextRequest } from 'next/server'
import { z } from 'zod'
import { authenticated, json, lupaClient, mutationGuard, originFor, readBody, throttle } from '@/lib/lupa/server'
import { getLupaAccess } from '@/lib/lupa/access'

export const runtime='nodejs'
const email=z.string().trim().email().max(254).transform(x=>x.toLowerCase())
const password=z.string().min(12).max(128)
const authSchema=z.discriminatedUnion('action',[
  z.object({action:z.literal('login'),email,password:z.string().min(1).max(128),next:z.literal('/lupaadmin').optional()}).strict(),
  z.object({action:z.literal('signup'),email,password,name:z.string().trim().min(1).max(100)}).strict(),
  z.object({action:z.literal('recover'),email}).strict(),
  z.object({action:z.literal('resend'),email}).strict(),
  z.object({action:z.literal('password'),password}).strict(),
  z.object({action:z.literal('logout')}).strict(),
])
function emailFailure(error:{code?:string;status?:number}) {
  console.error('[lupa] auth email failed',{code:error.code,status:error.status})
  if(error.status===429 || error.code==='over_email_send_rate_limit') return json({error:'O serviço atingiu o limite de envio de e-mails. Aguarde antes de tentar novamente.'},429)
  if(error.code==='email_address_not_authorized') return json({error:'O serviço de e-mail ainda não está configurado para enviar a este endereço. Entre em contato com o responsável pela Lupa.'},503)
  return json({error:'O serviço não conseguiu enviar o e-mail. Tente novamente mais tarde. Se continuar, fale com o responsável pela Lupa.'},503)
}
export async function POST(req: NextRequest) {
  const guard=mutationGuard(req)
  if(guard) return guard
  const limited=throttle(req,'auth',8)
  if(limited) return limited
  try {
    const parsed=authSchema.safeParse(await readBody(req,4096))
    if(!parsed.success) return json({error:'Confira os campos. Para criar ou alterar uma senha, use pelo menos 12 caracteres.'},400)
    const body=parsed.data
    const client=await lupaClient()
    if(body.action==='logout') {
      const {data:{user}}=await client.auth.getUser()
      if(!user || req.headers.get('x-lupa-user')!==user.id) return json({error:'A conta mudou. Reabra a plataforma.'},401)
      const {error}=await client.auth.signOut({scope:'local'})
      if(error) return json({error:'Não foi possível sair. Tente novamente.'},503)
      return json({redirect:'/lupaapp/entrar?mode=login'})
    }
    if(body.action==='password') {
      const auth=await authenticated()
      if(!auth) return json({error:'O link expirou. Solicite outro e-mail de recuperação.'},401)
      const {error}=await auth.client.auth.updateUser({password:body.password})
      if(error) return json({error:'Não foi possível alterar a senha. Escolha outra senha ou solicite um novo link.'},400)
      return json({redirect:'/lupaapp'})
    }
    if(body.action==='login') {
      const {data,error}=await client.auth.signInWithPassword({email:body.email,password:body.password})
      if(error?.code==='email_not_confirmed') return json({error:'Seu e-mail ainda não foi confirmado. Confira sua caixa de entrada e o spam e tente novamente.'},401)
      if(error || !data.user?.email_confirmed_at) return json({error:'Confira seu e-mail e senha e confirme seu e-mail antes de entrar.'},401)
      const access=await getLupaAccess(data.user.id,data.user)
      if(!access.allowed && body.next!=='/lupaadmin')return json({redirect:'/lupaapp/assinatura',subscription_required:true,status:access.friendly})
      return json({redirect:body.next??'/lupaapp'})
    }
    const redirect=`${originFor(req)}/lupaapp/confirmar`
    if(body.action==='resend') {
      const {error}=await client.auth.resend({type:'signup',email:body.email,options:{emailRedirectTo:redirect}})
      if(error) return emailFailure(error)
      return json({message:'Solicitação de reenvio recebida. Se este e-mail tiver um cadastro pendente, confira a caixa de entrada e o spam. Se já confirmou sua conta, entre com sua senha.'})
    }
    if(body.action==='signup') {
      const {data,error}=await client.auth.signUp({email:body.email,password:body.password,options:{data:{name:body.name},emailRedirectTo:redirect}})
      if(error) {
        if(error.status===429 || error.status===500 || error.code==='email_address_not_authorized' || error.code==='unexpected_failure') return emailFailure(error)
        return json({error:'Não foi possível concluir o cadastro. Confira os campos ou use a recuperação de acesso.'},400)
      }
      if(data.session && data.user?.email_confirmed_at) return json({redirect:'/lupaapp'})
      return json({message:'Se este for um novo cadastro, confira sua caixa de entrada e o spam para confirmar o e-mail. Se você já tem uma conta confirmada, nenhum novo e-mail de confirmação é enviado e a senha anterior continua valendo: use “Já tenho conta” ou “Esqueci a senha”. Para um cadastro ainda pendente, use “Reenviar confirmação”.'})
    }
    const {error}=await client.auth.resetPasswordForEmail(body.email,{redirectTo:`${redirect}?mode=recovery`})
    if(error) return emailFailure(error)
    return json({message:'Se houver uma conta com esse e-mail, você receberá um link para redefinir sua senha.'})
  } catch { return json({error:'Não foi possível acessar o serviço. Tente novamente.'},503) }
}
