export const dynamic = 'force-static'

export function GET() {
  return Response.json({
    name: 'Lupa — Análise que te ensina',
    short_name: 'Lupa',
    description: 'Acompanhe seus estudos de investimentos em um app na tela inicial.',
    id: '/lupaapp',
    start_url: '/lupaapp',
    scope: '/lupaapp',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#eef1f4',
    theme_color: '#12885d',
    lang: 'pt-BR',
    categories: ['finance', 'education'],
    icons: [
      { src: '/lupa-icon.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/lupa-icon.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/lupa-icon.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }, { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' } })
}
