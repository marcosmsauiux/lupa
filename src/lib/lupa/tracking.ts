import type { LupaTracking } from './content'

export function safeMetaPixelId(value:string) {
  return /^\d{5,25}$/.test(value) ? value : ''
}

export function metaPixelMarkup(nonce:string,tracking:LupaTracking,enabled:boolean) {
  const id=enabled?safeMetaPixelId(tracking.meta_pixel_id):''
  if(!id)return ''
  return `<script nonce="${nonce}">!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');</script>`
}

export function allowMetaPixel(headers:Record<string,string>,enabled:boolean) {
  if(!enabled)return headers
  headers['Content-Security-Policy']=headers['Content-Security-Policy']
    .replace("script-src 'nonce-", "script-src https://connect.facebook.net 'nonce-")
    .replace("img-src 'self' data:", "img-src 'self' data: https://www.facebook.com")
    .replace("connect-src 'self'", "connect-src 'self' https://www.facebook.com")
  return headers
}
