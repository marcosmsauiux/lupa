import { appVersion } from '@/lib/app-version'

export const dynamic = 'force-dynamic'

// Versão em execução. O service worker consulta esta rota para decidir se o
// aplicativo instalado está velho e precisa recarregar.
export function GET() {
  return Response.json({ version: appVersion() }, {
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
