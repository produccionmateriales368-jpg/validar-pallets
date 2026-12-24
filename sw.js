// Guarda la página para que abra rápido. Los datos de pallets nunca se guardan aquí: siempre se piden a Google.
const CAJA = 'validar-v12';
const ARCHIVOS = ['./', 'app.js', 'movil.js', 'manifest.webmanifest', 'icono-192.png', 'frutas.webp',
  'zxing.js', 'zxing_reader.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open(CAJA).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => x.startsWith('validar-') && x !== CAJA).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Primero la red, para recibir los cambios; sin señal, la copia guardada.
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(CAJA).then(c => c.put(e.request, copia))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
