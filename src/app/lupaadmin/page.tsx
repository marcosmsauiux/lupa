import { redirect } from 'next/navigation'
import { isLupaAdmin } from '@/lib/lupa/admin'
import { authenticated } from '@/lib/lupa/server'
import LupaAdmin from './LupaAdmin'

export const dynamic='force-dynamic'

export default async function LupaAdminPage() {
  const auth=await authenticated()
  if(!auth)redirect('/lupaadmin/entrar?next=/lupaadmin')
  if(!isLupaAdmin(auth.user))return <main style={{maxWidth:680,margin:'80px auto',padding:24,fontFamily:'system-ui'}}><h1>Acesso restrito</h1><p>Esta conta não está autorizada a administrar a Lupa.</p><a href="/lupaapp">Voltar para a Lupa</a></main>
  return <LupaAdmin />
}
