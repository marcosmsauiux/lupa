import { authenticated, json } from '@/lib/lupa/server'
import { getLupaAccess } from '@/lib/lupa/access'

export const runtime='nodejs'

export async function GET() {
  const auth=await authenticated()
  if(!auth)return json({active:false},401)
  try {
    const access=await getLupaAccess(auth.user.id,auth.user)
    return json({active:access.allowed})
  } catch { return json({active:false},503) }
}

