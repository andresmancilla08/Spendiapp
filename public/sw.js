// Shell offline mínimo. v2: el shell cacheado se REFRESCA en cada navegación
// con red. Con v1 se cacheaba '/' solo en el install y no se tocaba nunca más,
// así que una PWA instalada antes de un cambio de <head> podía seguir
// arrancando con el head viejo para siempre (p.ej. la barra de estado blanca de
// iOS: status-bar-style default cacheado tras el fix a black-translucent).
//
// La caché sigue en v2 a propósito: los avisos push no cambian lo que se
// guarda. El navegador ya instala este SW nuevo porque su contenido cambió
// (vercel.json lo sirve con max-age=0), y subir el nombre solo borraría un shell
// que sigue siendo válido.
const CACHE = 'spendia-shell-v2';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add('/')));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // Red OK → se sirve fresco y se actualiza el shell offline.
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put('/', copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match('/'))
  );
});

// ── Avisos push (FCM, mensajes solo de datos) ──────────────────────────────
//
// FCM entrega el objeto del mensaje tal cual: `{ data: { title, body, url, tag } }`.
// Se lee `data` y, por si el servidor algún día manda `notification`, también.
//
// SIEMPRE se muestra una notificación, aunque el mensaje llegue roto: en iOS un
// push que no muestra nada cuenta como "silencioso" y Safari retira el permiso
// después de unos pocos.

const DEFAULT_URL = '/notifications';

/** Solo rutas internas: un `url` con otro dominio no se abre nunca. */
function safeUrl(raw) {
  if (typeof raw !== 'string' || raw.charAt(0) !== '/' || raw.charAt(1) === '/' || raw.charAt(1) === '\\') {
    return DEFAULT_URL;
  }
  return raw;
}

function readPayload(event) {
  let json = {};
  try {
    json = event.data ? event.data.json() : {};
  } catch (err) {
    try { json = { data: { body: event.data ? event.data.text() : '' } }; } catch (e2) { json = {}; }
  }
  const data = (json && json.data) || {};
  const notif = (json && json.notification) || {};
  return {
    title: data.title || notif.title || 'Spendia',
    body: data.body || notif.body || '',
    url: safeUrl(data.url || DEFAULT_URL),
    tag: data.tag || notif.tag || undefined,
  };
}

self.addEventListener('push', (event) => {
  const p = readPayload(event);
  event.waitUntil(
    self.registration.showNotification(p.title, {
      body: p.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      // Con el mismo `tag`, un aviso nuevo reemplaza al anterior en vez de apilarse
      // (p.ej. los dos recordatorios del corte de la misma tarjeta).
      tag: p.tag,
      renotify: !!p.tag,
      data: { url: p.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const sameOrigin = wins.filter((w) => w.url.indexOf(self.location.origin) === 0);
      const win = sameOrigin.find((w) => w.focused) || sameOrigin[0];
      if (win) {
        // La app abierta navega por su cuenta (components/PushBridge.tsx), sin
        // recargar: con `client.navigate` se perdía el estado y se repetía el arranque.
        win.postMessage({ type: 'spendia:navigate', url: url });
        return win.focus();
      }
      // App cerrada: `src=push` le dice al arranque (AppGuard) que vaya a esa
      // pantalla en lugar de al inicio.
      const sep = url.indexOf('?') === -1 ? '?' : '&';
      return self.clients.openWindow(url + sep + 'src=push');
    })
  );
});
