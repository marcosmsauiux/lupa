export const lupaAuthCookieOptions = {
  name:'lupa-auth',
  httpOnly:true,
  secure:process.env.NODE_ENV==='production',
  sameSite:'lax' as const,
  path:'/',
  maxAge:60*60*24*30,
}
