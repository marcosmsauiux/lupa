import { lupaLanding } from '@/lib/lupa/landing'

export const runtime='nodejs'

export async function GET() {
  return lupaLanding()
}
