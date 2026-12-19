'use strict';
const CACHE = 'pethub-cliente-static-v11-notificacoes40';
const STATIC = ['/cliente-app/app.html', '/cliente-app/app.css', '/cliente-app/premium.css', '/cliente-app/visual.js', '/cliente-app/api.js', '/cliente-app/tema.js', '/cliente-app/app.js', '/cliente-app/assets/icon-192.png', '/cliente-app/assets/icon-512.png', '/cliente-app/assets/boas-vindas.webp'];
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC))); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('pethub-cliente-static-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', event => { if (event.data === 'ATUALIZAR')
    self.skipWaiting(); });
self.addEventListener('fetch', event => {
    const u = new URL(event.request.url);
    if (event.request.method !== 'GET' || u.origin !== self.location.origin)
        return;
    // Nem APIs, nem fotos privadas, nem respostas autenticadas são armazenadas.
    const key = u.pathname;
    if (!STATIC.includes(key))
        return;
    event.respondWith(fetch(event.request).then(r => { if (r.ok) {
        const c = r.clone();
        void caches.open(CACHE).then(cache => cache.put(key, c));
    } return r; }).catch(() => caches.match(key)));
});
function destinoPush(payload) {
    try {
        const url = new URL(payload.url || '/cliente-app/app.html', self.location.origin);
        if (url.origin === self.location.origin && url.pathname === '/cliente-app/app.html') return url.href;
    } catch {}
    return new URL('/cliente-app/app.html', self.location.origin).href;
}
self.addEventListener('push', event => {
    let p = {}; try { p = event.data.json(); } catch {}
    const icon = typeof p.icon === 'string' && /^\/api\/cliente-app\/loja\/[a-f0-9-]{36}\/logo$/.test(p.icon) ? p.icon : '/cliente-app/assets/icon-192.png';
    event.waitUntil(self.registration.showNotification(p.title || 'PetHub Tutor', {
        body: p.body || 'Há uma atualização no aplicativo.', icon, badge: '/cliente-app/assets/icon-512.png',
        tag: p.tag || 'cliente-aviso', renotify: false,
        data: { url: destinoPush(p) },
    }));
});
self.addEventListener('notificationclick', event => {
    event.notification.close();
    const url = destinoPush(event.notification.data || {}), loja = new URL(url).searchParams.get('loja');
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async windows => {
        const c = windows.find(c => { const u = new URL(c.url); return u.origin === self.location.origin && u.pathname === '/cliente-app/app.html' && u.searchParams.get('loja') === loja; });
        if (c) { await c.navigate(url); return c.focus(); }
        return self.clients.openWindow(url);
    }));
});
