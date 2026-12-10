// Cache do app inteiro: depois da primeira visita roda sem internet. Mude VERSAO a cada publicação.
const VERSAO = 'forja-9';
importScripts('catalogo.js');
const ARQUIVOS = ['./', 'catalogo.js', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'fonts/inter.ttf', 'fonts/space_grotesk.ttf', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

// o app em si é obrigatório; as fotos entram uma a uma (se uma falhar, o resto segue) para o catálogo funcionar sem internet
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(async c => {
    await c.addAll(ARQUIVOS);
    const fotos = CATALOGO.flatMap(x => [`img/${x.id}/0.jpg`, `img/${x.id}/1.jpg`]);
    await Promise.all(fotos.map(u => c.add(u).catch(() => {})));
  }));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // rede primeiro (atualização chega logo), cache quando estiver sem internet
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(VERSAO).then(k => k.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
