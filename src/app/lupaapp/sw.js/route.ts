export const dynamic = 'force-static'

const serviceWorker = String.raw`
const CACHE_NAME = 'lupa-pwa-v1';
const SAFE_ASSETS = [
  '/lupaapp/manifest.webmanifest',
  '/lupaapp/icon?size=180',
  '/lupaapp/icon?size=192',
  '/lupaapp/icon?size=512'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SAFE_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('lupa-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => new Response(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="theme-color" content="#12885d"><title>Lupa sem conexão</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef1f4;color:#102a26;font:16px system-ui,sans-serif}.card{width:min(88vw,420px);padding:28px;background:white;border-radius:20px;box-shadow:0 16px 50px #102a2620;text-align:center}.icon{font-size:42px}a{display:block;margin-top:20px;padding:13px;border-radius:12px;background:#12885d;color:white;text-decoration:none;font-weight:700}</style><main class="card"><div class="icon">⌕</div><h1>Você está sem internet</h1><p>A Lupa precisa se conectar para abrir seus dados com segurança. Assim que a conexão voltar, tente novamente.</p><a href="/lupaapp">Tentar novamente</a></main></html>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    )));
    return;
  }

  if (url.pathname === '/lupaapp/manifest.webmanifest' || url.pathname === '/lupaapp/icon') {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      return response;
    })));
  }
});
`

export function GET() {
  return new Response(serviceWorker, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Service-Worker-Allowed': '/lupaapp',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
