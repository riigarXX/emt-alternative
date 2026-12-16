// Service worker: cachea la "carcasa" de la app para que abra offline.
// Las llamadas a la API de la EMT nunca se cachean (los tiempos son en vivo).
// Otros orígenes (Supabase, Google, teselas del mapa) no se interceptan: el login y su
// redirección van siempre directos a la red.
const CACHE = 'bus-madrid-v9'
// Estado del aviso de llegada (ver push más abajo): no es caché de la app y sobrevive a los cambios de versión.
const ALERT_STATE = 'bus-alert-state'
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/icon-maskable-192.png', '/icon-maskable-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== ALERT_STATE).map((k) => caches.delete(k))))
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

// Aviso de llegada enviado por el servidor (Web Push, ver supabase/functions/push-alerts). Usa el
// mismo tag que el aviso de la app: si saltan los dos, la notificación se sustituye sin repetirse.
// La marca en ALERT_STATE permite a la app saber, aunque estuviera cerrada, que el aviso ya llegó.
// Los avisos programados (kind: 'schedule') no tocan el aviso único de la app: otro tag y sin marca.
self.addEventListener('push', (e) => {
  let d = {}
  try {
    d = (e.data && e.data.json()) || {}
  } catch (_) {
    d = {}
  }
  const title = typeof d.title === 'string' && d.title ? d.title.slice(0, 120) : 'Tu autobús está llegando'
  const body = typeof d.body === 'string' ? d.body.slice(0, 200) : ''
  const stop = typeof d.stop === 'string' && /^\d{1,6}$/.test(d.stop) ? d.stop : null
  const line = typeof d.line === 'string' ? d.line.slice(0, 10) : ''
  const scheduled = d.kind === 'schedule'
  const mark = stop && line && !scheduled
    ? caches.open(ALERT_STATE)
        .then((c) => c.put('/__alert-fired', new Response(JSON.stringify({ stop, line, title, t: Date.now() }), {
          headers: { 'Content-Type': 'application/json' },
        })))
        .catch(() => {})
    : Promise.resolve()
  e.waitUntil(Promise.all([
    self.registration.showNotification(title, {
      body,
      icon: '/icon-192.png',
      tag: scheduled ? 'bus-schedule' : 'bus-alert',
      renotify: false,
      data: { stop },
      vibrate: [200, 100, 200, 100, 300],
    }),
    // el aviso ya llegó: fuera la insignia con los minutos (src/lib/badge.ts). Los programados no la
    // tocan, porque podría estar mostrando un aviso único todavía en marcha.
    scheduled ? Promise.resolve() : Promise.resolve(self.navigator.clearAppBadge?.()).catch(() => {}),
    scheduled
      ? Promise.resolve()
      : mark.then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
        .then((list) => list.forEach((c) => c.postMessage({ type: 'alert-fired', stop, line }))),
  ]))
})
