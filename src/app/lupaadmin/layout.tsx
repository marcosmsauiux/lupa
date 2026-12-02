import type { Metadata, Viewport } from 'next'
import { appVersion } from '@/lib/app-version'
import PwaRegister from './PwaRegister'

export const metadata: Metadata = {
  title: 'Lupa Admin',
  description: 'Administre conteúdos, funil e assinaturas da Lupa.',
  manifest: '/lupaadmin/manifest.webmanifest',
  icons: {
    icon: '/lupa-icon.png',
    apple: '/lupa-icon.png',
  },
  appleWebApp: {
    capable: true,
    title: 'Lupa Admin',
    statusBarStyle: 'default',
  },
}

export const viewport: Viewport = {
  themeColor: '#10151b',
  width: 'device-width',
  initialScale: 1,
}

export default function LupaAdminLayout({ children }: { children: React.ReactNode }) {
  return <><PwaRegister version={appVersion()} />{children}</>
}
