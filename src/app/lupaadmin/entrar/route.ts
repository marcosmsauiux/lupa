import { GET as loginPage } from '@/app/lupa/entrar/route'

export const runtime = 'nodejs'

export async function GET() {
  return loginPage()
}
