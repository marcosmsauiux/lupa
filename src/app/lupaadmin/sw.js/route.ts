export const dynamic = 'force-static'

const serviceWorker = String.raw`
const CACHE_NAME = 'lupa-admin-pwa-v3';
const SAFE_ASSETS = ['/lupaadmin/manifest.webmanifest', '/lupaapp/icon?size=180', '/lupaapp/icon?size=192', '/lupaapp/icon?size=512'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SAFE_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('lupa-admin-pwa-') && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = data.title || 'Lupa';
  const options = { body: data.body || 'Nova atualização financeira.', tag: data.tag || 'lupa-finance', data: { url: data.url || '/lupaadmin' }, icon: '/lupa-icon.png', badge: '/lupa-icon.png' };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url || '/lupaadmin';
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => { for (const client of list) { if ('focus' in client) { client.navigate(url); return client.focus(); } } return clients.openWindow(url); }));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/lupaadmin')) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Lupa Admin sem conexão</title><style>body{font:16px system-ui;display:grid;place-items:center;min-height:100vh;background:#eef1f4;color:#1b2a3a}main{max-width:380px;padding:28px;text-align:center;background:white;border-radius:18px}a{display:inline-block;margin-top:14px;color:#12885d}</style><main><h1>Sem conexão</h1><p>Conecte-se à internet para abrir o Lupa Admin.</p><a href="/lupaadmin">Tentar novamente</a></main>', {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
    return;
  }
  if (url.pathname === '/lupaadmin/manifest.webmanifest') {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
  }
});
`

export function GET() {
  return new Response(serviceWorker, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'Service-Worker-Allowed': '/lupaadmin',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
