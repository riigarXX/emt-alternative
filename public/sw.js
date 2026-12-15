// Service worker: cachea la "carcasa" de la app para que abra offline.
// Las llamadas a la API de la EMT nunca se cachean (los tiempos son en vivo).
// Otros orígenes (Supabase, Google, teselas del mapa) no se interceptan: el login y su
// redirección van siempre directos a la red.
const CACHE = 'bus-madrid-v6'
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  // La página de relevo del login va siempre a la red: nunca debe acabar sirviéndose index.html.
  if (url.pathname === '/auth-relay.html') return

  // Navegación (incluida la vuelta del login con ?code=): red primero, caché como respaldo offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/index.html')))
    return
  }
  // Estáticos: stale-while-revalidate.
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()))
        return res
      }).catch(() => hit)
      return hit || net
    })
  )
})

// Aviso de llegada: al pulsar la notificación se abre la parada. Si la app ya está abierta se le
// pide que la abra (sin recargar ni perder su pila de pantallas); si no, se abre en /?stop=<id>.
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const raw = e.notification.data && e.notification.data.stop
  const stop = typeof raw === 'string' && /^\d{1,6}$/.test(raw) ? raw : null
  const url = stop ? '/?stop=' + stop : '/'
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const client = list.find((c) => new URL(c.url).origin === location.origin)
      if (!client) return self.clients.openWindow(url)
      if (stop) client.postMessage({ type: 'open-stop', stop })
      return client.focus()
    })
  )
})
