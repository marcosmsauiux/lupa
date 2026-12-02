import 'server-only'

export function lupaCommunityUrl() {
  const configured=process.env.LUPA_WHATSAPP_COMMUNITY_URL?.trim()
  if(!configured)return null
  try {
    const url=new URL(configured)
    if(url.protocol!=='https:'||url.hostname!=='chat.whatsapp.com')return null
    return url.toString()
  } catch {
    return null
  }
}
