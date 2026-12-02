import { lupaApp } from '@/lib/lupa/app'
import { lupaLanding } from '@/lib/lupa/landing'

export const runtime='nodejs'
export async function GET(req:Request) {
  return await lupaApp(req) ?? lupaLanding()
}
