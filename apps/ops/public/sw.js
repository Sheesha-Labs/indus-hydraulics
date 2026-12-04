/*
 * Indus Operations service worker (S30-T02, C43): Web Push only. No caching, no fetch handler: the console is
 * always read live from the server.
 *
 * 'push' shows the notification the server sent ({ title, body, url, tag }); 'notificationclick' focuses an
 * open console tab or opens the path. Only a same-origin path is ever opened: an absolute URL to anywhere else
 * falls back to /today.
 */

/** A console path for this origin, or '/today'. */
function safeUrl(raw, origin) {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return '/today'
  try {
    const u = new URL(raw, origin)
    return u.origin === origin ? u.pathname + u.search + u.hash : '/today'
  } catch {
    return '/today'
  }
}

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'Indus Operations'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' && data.tag ? data.tag : undefined,
      renotify: false,
      icon: '/icon.svg',
      data: { url: safeUrl(data.url, self.location.origin) },
    })
  )
})

async function openPath(path) {
  const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const tab = tabs.find((t) => new URL(t.url).origin === self.location.origin && 'focus' in t)
  if (!tab) return self.clients.openWindow(path)
  const focused = await tab.focus()
  return focused && 'navigate' in focused ? focused.navigate(path) : focused
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = safeUrl(event.notification.data && event.notification.data.url, self.location.origin)
  event.waitUntil(openPath(path))
})

if (typeof module !== 'undefined') module.exports = { safeUrl }
