import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // A vitrine, o quiz e o aplicativo são arquivos HTML lidos em tempo de
  // execução, e não módulos importados. Sem declarar isso o empacotamento para
  // produção não os leva junto, e as rotas quebram só no deploy.
  outputFileTracingIncludes: {
    '/lupa': ['./assets/lupa/*'],
    '/lupa/entrar': ['./assets/lupa/*'],
    '/lupa/conheca': ['./assets/lupa/*'],
    '/lupa/quiz': ['./assets/lupa/*'],
    '/lupaapp': ['./assets/lupa/*'],
    '/lupaapp/entrar': ['./assets/lupa/*'],
    '/lupaapp/assinatura': ['./assets/lupa/*'],
    '/lupaapp/obrigado': ['./assets/lupa/*'],
    '/lupaapp/confirmar': ['./assets/lupa/*'],
    '/lupaadmin/entrar': ['./assets/lupa/*'],
    '/conhecalupa': ['./assets/lupa/*'],
    '/conhecalupa/quiz': ['./assets/lupa/*'],
  },
}

export default nextConfig
