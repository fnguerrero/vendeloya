/* Los avisos, del lado de la app: activar y desactivar las notificaciones en ESTE dispositivo, elegir de qué avisar
   (preguntas, ventas, mensajes) y abrir lo que corresponde al tocar una. Vive aparte de app.js para poder probar el código REAL con un navegador de mentira
   (worker/test.mjs): todo lo que toca entra por `d`. Se carga en el navegador como `AvisosVY` y en los tests con
   require. El permiso se pide solo al tocar «Activar avisos». */
(function (raiz) {
  'use strict';

  const TEXTOS = {
    sinSoporte: 'Este navegador no permite recibir avisos. En iPhone o iPad, primero instalá la app (Compartir → Agregar a inicio) y abrila desde ese ícono.',
    bloqueado: 'Los avisos están bloqueados para esta app. Habilitá las notificaciones en los permisos del sitio (el ícono junto a la dirección, o los Ajustes del teléfono) y volvé a abrir esta pantalla.',
    sinClave: 'Primero cargá la clave de la app, acá abajo.',
    activos: 'Los avisos están activados en este dispositivo. Lo que tildes acá abajo se revisa cada 10 minutos.',
    fallando: 'Los avisos están activados en este dispositivo, pero la última revisión falló, así que puede que no te lleguen. Motivo: ',
    inactivos: 'Recibí una notificación en este dispositivo cuando entra una pregunta sin responder, una venta o un mensaje de post-venta.',
    sinPermiso: 'No diste el permiso, así que no se activó nada.',
    demo: 'Modo demo: no se pide permiso ni se anota este dispositivo.'
  };
  const ESPERA_SW = 10000;
  const TIPOS = ['preguntas', 'ventas', 'mensajes'];
  const todos = () => ({ preguntas: true, ventas: true, mensajes: true });

  const aB64u = datos => btoa(String.fromCharCode(...new Uint8Array(datos))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const deB64u = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

  /** ¿La suscripción del navegador se hizo con la clave que tiene hoy el Worker? (si no lo informa, se da por buena) */
  const mismaClave = (sub, clave) => !sub.options?.applicationServerKey || aB64u(sub.options.applicationServerKey) === clave;

  /** Los botones de Ajustes. `d`: $, api, demo, hayClave(), navegador, ventana, espera (ms para el service worker). */
  function crearAvisos(d) {
    const { $, api, demo, hayClave, navegador, ventana } = d;
    let ocupado = false;
    let demoActivos = false;
    let fallo = '';   // por qué falló la última revisión: lo cuenta el Worker junto con la clave
    let tipos = null; // de qué se avisa en este dispositivo, según el Worker (null = todavía no se sabe)
    let fila = Promise.resolve();   // de a una: una sincronización en vuelo no puede volver a anotar lo que se está desactivando

    const enFila = fn => { const r = fila.then(fn); fila = r.catch(() => {}); return r; };
    const soporta = () => !!(navegador.serviceWorker && ventana.PushManager && ventana.Notification);
    const permiso = () => ventana.Notification.permission;

    function mensaje(texto) {
      $('avisos-mensaje').textContent = texto || '';
      $('avisos-mensaje').hidden = !texto;
    }

    function ver(texto, { activar = false, activos = false } = {}) {
      $('avisos-estado').textContent = texto;
      $('avisos-activar').hidden = !activar;
      $('avisos-desactivar').hidden = !activos;
      $('avisos-probar').hidden = !activos;
      for (const id of ['avisos-activar', 'avisos-desactivar', 'avisos-probar']) $(id).disabled = ocupado;
      $('avisos-tipos').hidden = !activos || !tipos;
      for (const t of TIPOS) {
        $(`avisos-tipo-${t}`).checked = !!tipos?.[t];
        $(`avisos-tipo-${t}`).disabled = ocupado;
      }
    }

    async function suscripcionActual() {
      const registro = await navegador.serviceWorker.getRegistration();
      return registro ? registro.pushManager.getSubscription() : null;
    }

    async function registroListo() {
      if (!(await navegador.serviceWorker.getRegistration())) await navegador.serviceWorker.register('sw.js');
      let reloj;
      const tarde = new Promise((_, no) => { reloj = setTimeout(() => no(new Error('La app todavía no terminó de instalarse. Recargá la página y probá de nuevo.')), d.espera || ESPERA_SW); });
      try { return await Promise.race([navegador.serviceWorker.ready, tarde]); } finally { clearTimeout(reloj); }
    }

    async function pintar() {
      if (demo) return ver(TEXTOS.demo, { activar: !demoActivos, activos: demoActivos });
      if (!soporta()) return ver(TEXTOS.sinSoporte);
      if (permiso() === 'denied') return ver(TEXTOS.bloqueado);
      if (!hayClave()) return ver(TEXTOS.sinClave);
      let sub = null;
      try { sub = await suscripcionActual(); } catch { /* se ofrece activar: ahí sale el motivo */ }
      const activos = !!sub && permiso() === 'granted';
      return ver(activos ? (fallo ? TEXTOS.fallando + fallo : TEXTOS.activos) : TEXTOS.inactivos, { activar: !activos, activos });
    }

    /** Corre una acción de un botón: sin doble toque, con el motivo a la vista si falla. */
    async function accion(fn) {
      if (ocupado) return;
      ocupado = true;
      for (const id of ['avisos-activar', 'avisos-desactivar', 'avisos-probar']) $(id).disabled = true;
      mensaje('');
      try { await fn(); }
      catch (e) { mensaje(e.message); }
      finally { ocupado = false; await pintar(); }
    }

    function activar() {
      return accion(async () => {
        if (demo) { demoActivos = true; tipos = todos(); mensaje('Modo demo: así se ve con los avisos activados.'); return; }
        if (!soporta() || !hayClave()) return;
        // Primero el permiso, sin nada que esperar antes: el navegador solo lo muestra pegado al toque del botón.
        const respuesta = await ventana.Notification.requestPermission();
        if (respuesta !== 'granted') { mensaje(respuesta === 'denied' ? '' : TEXTOS.sinPermiso); return; }
        await enFila(async () => {
          const { clave, fallo: motivo } = await api('/api/avisos/clave');
          fallo = motivo || '';
          const registro = await registroListo();
          let sub = await registro.pushManager.getSubscription();
          if (sub && !mismaClave(sub, clave)) { await sub.unsubscribe(); sub = null; }
          sub = sub || await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64u(clave) });
          try { tipos = (await api('/api/avisos/suscribir', { ...sub.toJSON(), tipos: todos() })).tipos || todos(); }
          catch (e) { await sub.unsubscribe().catch(() => {}); throw new Error(`No se pudieron activar los avisos: ${e.message}`); }
        });
        mensaje('Listo: avisos activados. Probalos con «Mandar aviso de prueba».');
      });
    }

    function desactivar() {
      return accion(async () => {
        if (demo) { demoActivos = false; tipos = null; mensaje('Modo demo: avisos desactivados.'); return; }
        await enFila(async () => {
          const sub = await suscripcionActual();
          if (!sub) return;
          // Si el Worker no contesta igual se corta acá: el servicio de push da de baja la dirección y el Worker la borra.
          try { await api('/api/avisos/desuscribir', { endpoint: sub.endpoint }); } catch { /* ver arriba */ }
          await sub.unsubscribe();
          tipos = null;
        });
        mensaje('Avisos desactivados en este dispositivo.');
      });
    }

    /** Se tildó o destildó un tipo: va al Worker lo que muestran las casillas. Si no se puede, vuelven a como estaban. */
    function elegirTipos() {
      const elegidos = Object.fromEntries(TIPOS.map(t => [t, !!$(`avisos-tipo-${t}`).checked]));
      if (ocupado) return pintar();
      return accion(async () => {
        if (demo) { tipos = elegidos; mensaje('Modo demo: no se guarda nada.'); return; }
        await enFila(async () => {
          const sub = await suscripcionActual();
          if (!sub) return;
          try { tipos = (await api('/api/avisos/suscribir', { ...sub.toJSON(), tipos: elegidos })).tipos || elegidos; }
          catch (e) { throw new Error(`No se pudo guardar el cambio: ${e.message}`); }
          mensaje('Guardado.');
        });
      });
    }

    function probar() {
      return accion(async () => {
        if (demo) { mensaje('Modo demo: no se manda ningún aviso.'); return; }
        await enFila(async () => {
          const sub = await suscripcionActual();
          if (!sub) return;
          try { await api('/api/avisos/prueba', { endpoint: sub.endpoint }); }
          catch (e) {
            if (e.status === 410) await sub.unsubscribe().catch(() => {});
            throw e;
          }
          mensaje('Aviso de prueba enviado: tiene que aparecer en unos segundos.');
        });
      });
    }

    /** Al abrir la app o Ajustes: si este dispositivo ya estaba activado, se asegura de que el Worker lo siga teniendo. */
    function sincronizar() {
      if (demo || !soporta() || !hayClave() || permiso() !== 'granted') return Promise.resolve();
      return enFila(async () => {
        const sub = await suscripcionActual();
        if (!sub) return;
        const { clave, fallo: motivo } = await api('/api/avisos/clave');
        fallo = motivo || '';
        if (!mismaClave(sub, clave)) { await sub.unsubscribe(); return; }
        tipos = (await api('/api/avisos/suscribir', sub.toJSON())).tipos || tipos;
      }).catch(() => {});   // sin señal o con la clave mal: se intenta la próxima
    }

    async function alAbrirAjustes() {
      mensaje('');
      await pintar();
      await sincronizar();
      await pintar();
    }

    /** Cerrar sesión: este dispositivo deja de recibir avisos (no necesita la clave, que se está borrando). */
    function alCerrarSesion() {
      if (demo || !soporta()) return Promise.resolve();
      return enFila(async () => { await (await suscripcionActual())?.unsubscribe(); }).catch(() => {});
    }

    return { activar, desactivar, probar, elegirTipos, sincronizar, alAbrirAjustes, alCerrarSesion, pintar };
  }

  /* ---------- al tocar un aviso ---------- */

  /** ?preguntas=<registro> → { registroId, resto (lo demás de la dirección) }; ?venta=<id> → { venta, resto };
   *  null si no viene de un aviso. */
  function destinoDeAviso(busqueda) {
    const q = new URLSearchParams(busqueda);
    const clave = q.has('venta') ? 'venta' : q.has('preguntas') ? 'preguntas' : null;
    if (!clave) return null;
    const valor = q.get(clave) || '';
    q.delete(clave);
    const resto = q.toString();
    return { ...(clave === 'venta' ? { venta: valor } : { registroId: valor }), resto: resto ? `?${resto}` : '' };
  }

  /** `d`: $, pub (el estado del panel), toast, abrirPublicacion, cargarPreguntasDe, sinGuardar(), registros(). */
  function crearApertura(d) {
    const { $, pub, toast } = d;
    const escribiendo = () => [...$('pub-preguntas').querySelectorAll('textarea')].some(t => t.value.trim());
    return function abrir(registroId) {
      const r = d.registros().find(x => x.id === registroId && x.estado === 'publicada');
      if (!r) {
        toast(registroId ? 'No encontré esa publicación en el historial. Tocá Actualizar o respondé desde MercadoLibre.'
          : 'Esa pregunta es de una publicación que no está en el historial: sumala con «Importar de MercadoLibre» o respondé desde MercadoLibre.');
        return;
      }
      if ($('pub').open) {
        // Con una respuesta a medio escribir o un cambio en marcha no se pisa nada.
        if (pub.ocupado || escribiendo()) { toast('Llegó una pregunta nueva: terminá con esta y volvé a abrir la publicación.'); return; }
        if (pub.reg?.id === r.id) return d.cargarPreguntasDe(r.id);   // solo las preguntas: precio, stock y descripción quedan
        // Pasar a otra publicación pisaría lo escrito acá.
        if (d.sinGuardar()) { toast('Llegó una pregunta nueva y acá hay cambios sin guardar: guardalos, o cerrá esta publicación para descartarlos, y después abrí la otra.'); return; }
      }
      return d.abrirPublicacion(r);
    };
  }

  const api = { crearAvisos, crearApertura, destinoDeAviso, TEXTOS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.AvisosVY = api;
})(typeof window !== 'undefined' ? window : globalThis);
