import { NextRequest } from 'next/server'
import { shell } from '@/lib/lupa/html'

export const runtime = 'nodejs'

export async function GET(req: NextRequest) {
  if(req.nextUrl.searchParams.has('erro'))return shell('Checkout indisponível','<section class="card"><h1>Não foi possível abrir o pagamento</h1><p>Tente novamente. Se o problema continuar, aguarde alguns instantes.</p><a class="btn" href="/lupaapp/assinatura">Tentar checkout novamente</a><a class="btn ghost" href="/conhecalupa#planos">Voltar</a></section>','',503)
  return shell('Pagamento enviado','<section class="card"><h1>Pagamento enviado ✓</h1><p>Assim que o provedor confirmar o pagamento, a Lupa enviará ao e-mail da compra o link para definir sua senha.</p><p>Verifique também a caixa de spam. A confirmação costuma chegar em poucos instantes.</p><a class="btn" href="/lupaapp/entrar?mode=recover">Solicitar link de primeiro acesso</a><a class="btn ghost" href="/lupaapp/entrar?mode=login">Já tenho senha: entrar</a></section>')
}
