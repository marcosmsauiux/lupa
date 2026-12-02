import 'server-only'
import type { User } from '@supabase/supabase-js'
import { authenticated } from './server'

export function isLupaAdmin(user:User) {
  if(user.app_metadata?.lupa_admin===true)return true
  const allowed=(process.env.LUPA_ADMIN_EMAILS??'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean)
  return !!user.email && allowed.includes(user.email.toLowerCase())
}

export async function authenticatedLupaAdmin() {
  const auth=await authenticated()
  return auth && isLupaAdmin(auth.user) ? auth : null
}
