// Service worker: guarda todos los archivos para que la app funcione sin internet.
const VERSION = 'ajedrez-v10';
const ASSETS = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'book.json',
  'lib/chess.js', 'explain.js', 'vision.js', 'openings.js',
  'engine/stockfish-18-lite-single.js', 'engine/stockfish-18-lite-single.wasm',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  ...['K', 'Q', 'R', 'B', 'N', 'P'].flatMap((p) => [`pieces/w${p}.svg`, `pieces/b${p}.svg`]),
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'ajedrez-share').map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // Compartir a la app (Android): llega por POST con la imagen o el texto; se guarda y se abre la app
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share')) {
    e.respondWith((async () => {
      const f = await req.formData();
      const c = await caches.open('ajedrez-share');
      const img = f.getAll('image').find((x) => x && x.type && x.type.startsWith('image/'));
      if (img) await c.put('share-image', new Response(img, { headers: { 'content-type': img.type } }));
      const txt = ['title', 'text', 'url'].map((k) => f.get(k)).filter((x) => typeof x === 'string' && x).join('\n');
      if (txt) await c.put('share-text', new Response(txt));
      return Response.redirect('./?shared=1', 303);
    })());
    return;
  }
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match('index.html'))));
});
