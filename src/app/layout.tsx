import type { Metadata } from 'next'

// As telas da Lupa carregam o próprio CSS: a vitrine e o aplicativo são HTML
// servido pelo servidor, e o painel traz os estilos junto do componente. Este
// layout existe só para o App Router ter uma raiz.
export const metadata: Metadata = {
  title: 'Lupa',
  description: 'Análise que te ensina.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  )
}
