/* Service worker mínimo: hace instalable la app y la abre sin señal.
   Red primero: lo cacheado es solo el respaldo. Al tocar el shell, subir VERSION. */
const VERSION = 'vendeloya-59';
const SHELL = ['./', 'index.html', 'styles.css?v=43', 'config.js?v=1', 'respaldo.js?v=2', 'panel.js?v=6', 'importar.js?v=2', 'ventas.js?v=3', 'avisos.js?v=4', 'respuestas.js?v=2', 'cuadrar.js?v=1', 'para-revisar.js?v=1', 'app.js?v=51', 'editor.js?v=6', 'manifest.webmanifest', 'icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/* Aviso de preguntas nuevas: lo manda el Worker (cron). Siempre se muestra algo: lo exige el navegador. */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json() || {}; } catch { /* sin datos legibles: va el texto general */ }
  e.waitUntil(self.registration.showNotification(d.titulo || 'VendeloYa', {
    body: d.texto || 'Tenés una pregunta sin responder.',
    tag: d.tag || 'preguntas',
    data: { registroId: d.registroId || '', prueba: !!d.prueba }
  }));
});

/* Al tocarlo: la app en las preguntas. Si ya está abierta se le avisa, sin recargar (no se pierde lo que se editaba). */
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const { registroId = '', prueba = false } = e.notification.data || {};
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = ventanas.find(v => v.url.startsWith(self.registration.scope) && !new URL(v.url).searchParams.has('demo'));
    if (app) {
      if (!prueba) app.postMessage({ tipo: 'abrir-preguntas', registroId });
      return app.focus();
    }
    return self.clients.openWindow(prueba ? './' : `./?preguntas=${encodeURIComponent(registroId)}`);
  })());
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Al Worker no se lo toca: sus respuestas no se cachean nunca.
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => { const copia = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request))
  );
});
