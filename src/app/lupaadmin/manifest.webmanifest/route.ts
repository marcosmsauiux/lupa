export const dynamic = 'force-static'

export function GET() {
  return Response.json({
    name: 'Lupa Admin',
    short_name: 'Lupa Admin',
    description: 'Painel de operação da Lupa.',
    id: '/lupaadmin',
    start_url: '/lupaadmin',
    scope: '/lupaadmin',
    display: 'standalone',
    background_color: '#eef1f4',
    theme_color: '#10151b',
    lang: 'pt-BR',
    icons: [
      { src: '/lupa-icon.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/lupa-icon.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  }, { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' } })
}
