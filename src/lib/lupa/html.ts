import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'

export function escapeHtml(value:unknown) {
  return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
}
export async function asset(name:string) { return readFile(join(process.cwd(),'assets','lupa',name),'utf8') }
export function secureHeaders(nonce:string) {
  return {
    'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'private, no-store, max-age=0',
    'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; script-src-attr 'none'; worker-src 'self'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https://img.youtube.com https:; connect-src 'self'; frame-src https://www.youtube-nocookie.com; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'`,
    'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
    'X-Robots-Tag':'noindex, nofollow',
  }
}
export async function shell(title:string,body:string,script='',status=200) {
  const nonce=randomBytes(18).toString('base64')
  const original=await asset('original.html')
  const head=original.slice(original.indexOf('<head>')+6,original.indexOf('</head>')).replace(/<title>[\s\S]*?<\/title>/,`<title>${escapeHtml(title)} · Lupa</title>`)
  const logo='<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="40" cy="40" r="24"/><polyline points="28,47.5 36,41.5 44,44.5 52,32.5" stroke-width="3.5"/><line x1="57" y1="57" x2="78" y2="78"/><circle cx="52" cy="32.5" r="2.4" fill="currentColor" stroke="none"/></svg>'
  const html=`<!doctype html><html lang="pt-BR"><head>${head}<style>[hidden]{display:none!important}a.btn{display:block;text-decoration:none;text-align:center}button:disabled{opacity:.6;cursor:wait}.auth-header{text-align:center}.auth-header .sub{margin-left:auto;margin-right:auto}.auth-links{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin:18px 0}.auth-links button{font:inherit;color:var(--accent);background:none;border:0;cursor:pointer}#authMessage{min-height:24px;white-space:pre-line}.auth-logo{display:inline-flex;align-items:center;gap:10px;color:var(--ink);font-family:'Space Grotesk',sans-serif;font-size:2rem;font-weight:700;text-decoration:none}.auth-logo svg{width:38px;height:38px;flex:none;color:var(--accent)}.auth-password{position:relative}.auth-password input{padding-right:54px}.auth-password-toggle{position:absolute;right:4px;top:50%;transform:translateY(-50%);display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--mut);cursor:pointer}.auth-password-toggle:hover{color:var(--accent)}.auth-password-toggle:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}.auth-password-toggle svg{width:22px;height:22px}</style></head><body><main class="wrap"><header class="auth-header"><a class="auth-logo" href="/lupaapp">${logo}<span>Lupa</span></a><p class="sub">Análise que te ensina</p></header>${body}</main>${script?`<script nonce="${nonce}">${script}</script>`:''}</body></html>`
  return new Response(html,{status,headers:secureHeaders(nonce)})
}
