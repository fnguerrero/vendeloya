/* "Ventas": las ventas de la cuenta de MercadoLibre y los mensajes de post-venta. Vive aparte de app.js para poder
   probar el código REAL con un DOM de mentira (worker/test.mjs): todo lo que toca entra por `d`. Se carga en el
   navegador como `VentasML` y en los tests con require.

   Los datos de quien compra se muestran y nada más: quedan en memoria, nunca en localStorage ni en el historial.
   Un mensaje sale solo con «Sí, enviar», después de ver el texto, y no se reintenta solo. */
(function (raiz) {
  'use strict';

  const MAX_MENSAJE = 350;   // lo mismo que valida el Worker
  const PAGOS = { approved: 'Pago acreditado', pending: 'Pago pendiente', in_process: 'Pago en proceso', authorized: 'Pago autorizado',
    rejected: 'Pago rechazado', cancelled: 'Pago cancelado', refunded: 'Pago devuelto', charged_back: 'Contracargo', in_mediation: 'Pago en reclamo' };
  const ENVIOS = { pending: 'Envío pendiente', handling: 'Preparando el envío', ready_to_ship: 'Listo para despachar', shipped: 'En camino',
    delivered: 'Entregado', not_delivered: 'No se pudo entregar', cancelled: 'Envío cancelado', sin_entregar: 'Todavía sin entregar', no_shipping: 'Sin envío: se coordina' };
  const BLOQUEOS = { blocked_by_time: 'pasó el plazo para escribir', blocked_by_buyer: 'quien compró la bloqueó', blocked_by_mediation: 'hay un reclamo abierto',
    blocked_by_fulfillment: 'el envío lo maneja MercadoLibre', blocked_by_payment: 'el pago todavía no está acreditado', blocked_by_cancelled_order: 'la venta está cancelada' };
  const DUDOSO = 'No sé si el mensaje llegó. Mirá la conversación antes de mandarlo de nuevo.';

  /** Lo que se va a mandar, tal cual lo deja el Worker. */
  const limpiarMensaje = t => String(t || '').replace(/\r\n?/g, '\n').trim();

  function errorDeMensaje(t) {
    if (!t) return 'Escribí el mensaje.';
    if (t.length > MAX_MENSAJE) return `Te pasaste: MercadoLibre acepta hasta ${MAX_MENSAJE} caracteres y van ${t.length}.`;
    return '';
  }

  function fechaVenta(iso) {
    const d = new Date(iso || '');
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function estadoDeVenta(v) {
    return [
      v.estado === 'cancelled' ? 'Venta cancelada' : '',
      v.pago ? PAGOS[v.pago] || `Pago: ${v.pago}` : '',
      v.envio ? ENVIOS[v.envio] || `Envío: ${v.envio}` : ''
    ].filter(Boolean).join(' · ');
  }

  const productoCorto = p => [p.titulo, p.variante, `${p.cantidad} u.`].filter(Boolean).join(' · ');

  /** Las tres líneas de una venta en la lista. */
  function resumenDeVenta(v, pesos) {
    const [primero, ...resto] = v.productos || [];
    return {
      titulo: primero ? `${productoCorto(primero)}${resto.length ? ` (y ${resto.length} más)` : ''}` : `Venta ${v.id}`,
      detalle: [fechaVenta(v.fecha), v.total === null ? '' : pesos(v.total), estadoDeVenta(v)].filter(Boolean).join(' · '),
      comprador: v.comprador ? `Compró: ${v.comprador}` : ''
    };
  }

  /** Las ventas nuevas corren las posiciones: al pedir más puede volver a venir una que ya está. */
  function sumarVentas(anteriores, nuevas) {
    const vistas = new Set(anteriores.map(v => v.id));
    return [...anteriores, ...nuevas.filter(v => !vistas.has(v.id) && vistas.add(v.id))];
  }

  /** El diálogo. `d`: $, crear(etiqueta), api, pesos, alVerRegistro(id). */
  function crearVentas(d) {
    const { $, crear, api, pesos, alVerRegistro } = d;
    let ventas = [];
    let siguiente = null;       // dónde seguir (null = no hay más)
    let reintentar = null;      // el pedido de la lista que falló
    let cargando = false;
    let vuelta = 0;             // cada apertura: la respuesta de una anterior no se mezcla
    let errorLista = '';

    let actual = null;          // la venta abierta
    let mensajes = [];
    let bloqueo = null;
    let incompleto = false;
    let leida = false;          // la conversación se pudo leer: sin verla no se escribe
    let leyendo = false;
    let errorCharla = '';
    let vueltaCharla = 0;

    const borradores = new Map();   // venta → lo escrito sin enviar (solo en memoria)
    let aConfirmar = null;          // { venta, texto }: lo que se está mostrando para confirmar
    let enviando = false;
    let avisoEnvio = null;          // { tipo, texto }

    function avisar(id, tipo, texto) {
      const caja = $(id);
      caja.hidden = !texto;
      caja.className = `avisos${tipo ? ` ${tipo}` : ''}`;
      const p = crear('p');
      p.textContent = texto || '';
      caja.replaceChildren(p);
    }

    const renglon = (etiqueta, clase, texto) => {
      const e = crear(etiqueta);
      if (clase) e.className = clase;
      e.textContent = texto;
      return e;
    };

    function pintarLista() {
      $('ventas-lista').replaceChildren(...ventas.map(v => {
        const r = resumenDeVenta(v, pesos);
        const li = crear('li');
        const boton = crear('button');
        boton.type = 'button';
        boton.className = 'venta';
        boton.onclick = () => abrirVenta(v);
        boton.append(renglon('strong', '', r.titulo), renglon('span', '', r.detalle), ...(r.comprador ? [renglon('span', '', r.comprador)] : []));
        li.append(boton);
        return li;
      }));
      $('ventas-estado').textContent = cargando ? 'Buscando ventas en MercadoLibre…'
        : !ventas.length && reintentar === null ? 'Todavía no hay ventas en esta cuenta.' : '';
      avisar('ventas-aviso', 'error', errorLista);
      $('ventas-mas').hidden = siguiente === null && reintentar === null;
      $('ventas-mas').disabled = cargando;
      $('ventas-mas').textContent = reintentar !== null ? 'Reintentar' : 'Ver más';
    }

    const puedeResponder = () => !!actual && leida && !bloqueo;

    function pintarDetalle() {
      const v = actual;
      $('ventas-venta').replaceChildren(
        ...(v.productos || []).map(p => renglon('strong', '', `${productoCorto(p)}${p.precio === null ? '' : ` · ${pesos(p.precio)} c/u`}`)),
        renglon('span', '', [fechaVenta(v.fecha), v.total === null ? '' : `Total ${pesos(v.total)}`].filter(Boolean).join(' · ')),
        renglon('span', '', estadoDeVenta(v)),
        renglon('span', '', v.comprador ? `Compró: ${v.comprador}` : '')
      );
      $('ventas-ver').href = v.link;
      $('ventas-registro').hidden = !(v.productos || []).some(p => p.registroId);

      $('ventas-mensajes').replaceChildren(...mensajes.map(m => {
        const li = crear('li');
        li.className = m.mio ? 'mio' : '';
        const quien = [m.mio ? 'Vos' : v.comprador || 'Quien compró', fechaVenta(m.fecha)].filter(Boolean).join(' · ');
        const notas = [
          m.adjuntos ? 'Tiene un archivo adjunto: miralo en MercadoLibre.' : '',
          m.moderado ? 'MercadoLibre frenó este mensaje: la otra parte no lo ve.' : ''
        ].filter(Boolean);
        li.append(renglon('small', '', quien), renglon('p', '', m.texto), ...notas.map(t => renglon('small', 'nota', t)));
        return li;
      }));
      $('ventas-mensajes-estado').textContent = leyendo ? 'Leyendo los mensajes…'
        : errorCharla ? ''
          : bloqueo ? `MercadoLibre tiene cerrada esta conversación: ${BLOQUEOS[bloqueo] || bloqueo}.`
            : incompleto ? 'Hay más mensajes: la conversación completa está en MercadoLibre.'
              : leida && !mensajes.length ? 'Todavía no hay mensajes en esta venta.' : '';
      avisar('ventas-mensajes-aviso', 'error', errorCharla);
      $('ventas-mensajes-actualizar').textContent = errorCharla ? 'Reintentar' : 'Actualizar mensajes';
      $('ventas-mensajes-actualizar').disabled = leyendo || enviando;
      pintarRespuesta();
    }

    function pintarRespuesta() {
      const largo = limpiarMensaje($('ventas-texto').value).length;
      $('ventas-responder').hidden = !!aConfirmar || !!bloqueo;
      $('ventas-texto').disabled = enviando;
      $('ventas-contador').textContent = `${largo} / ${MAX_MENSAJE}`;
      $('ventas-contador').className = `ayuda${largo > MAX_MENSAJE ? ' pasado' : ''}`;
      $('ventas-revisar').disabled = enviando || leyendo || !puedeResponder() || !largo || largo > MAX_MENSAJE;
      $('ventas-revisar').textContent = enviando ? 'Enviando…' : 'Revisar y enviar';
      $('ventas-confirmar').hidden = !aConfirmar;
      $('ventas-confirmar-para').textContent = aConfirmar ? `Se lo vas a mandar a ${aConfirmar.venta.comprador || 'quien compró'}:` : '';
      $('ventas-confirmar-texto').textContent = aConfirmar ? aConfirmar.texto : '';
      avisar('ventas-envio-aviso', avisoEnvio?.tipo, avisoEnvio?.texto);
    }

    function pintar() {
      $('ventas-lista-caja').hidden = !!actual;
      $('ventas-detalle').hidden = !actual;
      $('ventas-volver').disabled = enviando;
      if (actual) pintarDetalle();
      else pintarLista();
    }

    async function cargar(desde) {
      if (cargando) return;
      const mia = vuelta;
      cargando = true;
      reintentar = null;
      errorLista = '';
      pintar();
      try {
        const r = await api(`/api/ventas?desde=${desde}`);
        if (mia !== vuelta) return;
        ventas = sumarVentas(ventas, r.ventas || []);
        siguiente = r.siguiente ?? null;
      } catch (e) {
        if (mia !== vuelta) return;
        reintentar = desde;
        errorLista = `No se pudieron traer las ventas: ${e.message}`;
      }
      cargando = false;
      pintar();
    }

    function abrir() {
      if (enviando) { $('ventas').showModal(); return; }   // se cerró a la fuerza mientras enviaba: se vuelve a mostrar
      vuelta++;
      vueltaCharla++;
      ventas = [];
      siguiente = null;
      reintentar = null;
      cargando = false;
      actual = null;
      aConfirmar = null;
      $('ventas').showModal();
      return cargar(0);
    }

    function verMas() {
      const desde = reintentar ?? siguiente;
      if (desde !== null) return cargar(desde);
    }

    async function leerMensajes() {
      if (!actual) return;
      const venta = actual;
      const mia = ++vueltaCharla;
      leyendo = true;
      errorCharla = '';
      pintar();
      try {
        const r = await api(`/api/ventas/${venta.conversacion}/mensajes`);
        if (mia !== vueltaCharla) return;
        mensajes = r.mensajes || [];
        bloqueo = r.bloqueo || null;
        incompleto = !!r.incompleto;
        leida = true;
      } catch (e) {
        if (mia !== vueltaCharla) return;
        leida = false;
        errorCharla = `No se pudieron leer los mensajes: ${e.message}`;
      }
      leyendo = false;
      pintar();
    }

    function abrirVenta(venta) {
      if (enviando) return;
      actual = venta;
      mensajes = [];
      bloqueo = null;
      incompleto = false;
      leida = false;
      aConfirmar = null;
      avisoEnvio = null;
      $('ventas-texto').value = borradores.get(venta.id) || '';
      return leerMensajes();
    }

    function actualizarMensajes() {
      if (!leyendo && !enviando) return leerMensajes();
    }

    function volver() {
      if (enviando) return;
      vueltaCharla++;
      leyendo = false;
      actual = null;
      aConfirmar = null;
      pintar();
    }

    function escribir() {
      if (!actual) return;
      borradores.set(actual.id, $('ventas-texto').value);
      pintarRespuesta();
    }

    /** Primer paso: mostrar el texto. Acá no se envía nada. */
    function revisar() {
      if (enviando || leyendo || !puedeResponder()) return;
      const texto = limpiarMensaje($('ventas-texto').value);
      const error = errorDeMensaje(texto);
      avisoEnvio = error ? { tipo: 'error', texto: error } : null;
      aConfirmar = error ? null : { venta: actual, texto };
      pintarRespuesta();
    }

    function editar() {
      if (enviando) return;
      aConfirmar = null;
      pintarRespuesta();
    }

    /** Segundo paso, el único que envía: exactamente el texto mostrado, una sola vez. */
    async function enviar() {
      const pedido = aConfirmar;
      if (!pedido || enviando || actual !== pedido.venta) return;
      aConfirmar = null;
      enviando = true;
      avisoEnvio = { tipo: '', texto: 'Enviando…' };
      pintar();
      let releer = false;
      try {
        await api(`/api/ventas/${pedido.venta.id}/mensaje`, { texto: pedido.texto });
        borradores.delete(pedido.venta.id);
        $('ventas-texto').value = '';
        avisoEnvio = { tipo: 'ok', texto: 'Mensaje enviado.' };
        releer = true;
      } catch (e) {
        // Sin respuesta o con un error del servidor, pudo haber salido: se avisa y se muestra la conversación. No se reenvía.
        releer = !e.status || e.status >= 500;
        avisoEnvio = { tipo: 'error', texto: releer ? DUDOSO : e.message };
      }
      enviando = false;
      pintar();
      if (releer) await leerMensajes();
    }

    function verRegistro() {
      const id = (actual?.productos || []).find(p => p.registroId)?.registroId;
      if (!id || enviando) return;
      $('ventas').close();
      return alVerRegistro(id);
    }

    function esperarEnvio() {
      avisoEnvio = { tipo: '', texto: 'Esperá a que termine de enviar.' };
      pintarRespuesta();
    }

    function cerrar() {
      if (enviando) { esperarEnvio(); return; }
      vuelta++;
      vueltaCharla++;
      aConfirmar = null;
      $('ventas').close();
    }

    /** Esc o "atrás": mientras envía se espera; con la confirmación a la vista, vuelve a editar. */
    function alCancelar(evento) {
      if (enviando) { evento.preventDefault(); esperarEnvio(); return; }
      if (aConfirmar) { evento.preventDefault(); editar(); return; }
      vuelta++;
      vueltaCharla++;
    }

    return { abrir, verMas, abrirVenta, actualizarMensajes, volver, escribir, revisar, editar, enviar, verRegistro, cerrar, alCancelar };
  }

  /**
   * Las rutas de ventas en el modo demo: todo inventado y solo en memoria. `fallas`: ventas, mensajes o enviar.
   * `registros()` da los ids de registros del demo, para enlazar la primera venta con uno.
   */
  function crearDemo({ fallas = new Set(), registros = () => [], ahora = () => Date.now() } = {}) {
    const hace = horas => new Date(ahora() - horas * 3600e3).toISOString();
    const venta = (n, horas, comprador, productos, total, extra = {}) => ({ id: `200000000000${n}`, conversacion: `200000000000${n}`, fecha: hace(horas), estado: 'paid', pago: 'approved',
      envio: 'sin_entregar', total, comprador, link: 'https://www.mercadolibre.com.ar', productos, ...extra });
    const producto = (titulo, precio, extra = {}) => ({ mlId: null, titulo, variante: '', cantidad: 1, precio, registroId: null, ...extra });
    const paginas = () => [[
      venta(1, 3, 'Ana Ejemplo', [producto('Taladro Percutor 500W', 45000, { registroId: registros()[0] || null })], 45000),
      venta(2, 28, 'COMPRADOR.DEMO', [producto('Zapatillas Urbanas de Cuero', 38000, { variante: 'Talle: 40', cantidad: 2 })], 76000, { envio: 'shipped' }),
      venta(3, 200, 'Bruno de Prueba', [producto('Cafetera Express de 15 Bares', 95000)], 95000, { envio: 'delivered' })
    ], [
      venta(4, 700, 'DEMO_USUARIO', [producto('Monitor 24 Pulgadas Full HD', 120000)], 120000, { estado: 'cancelled', pago: 'refunded', envio: null })
    ]];
    const mensaje = (id, mio, texto, horas) => ({ id, mio, texto, fecha: hace(horas), adjuntos: 0, moderado: false });
    const charlas = {
      2000000000001: [mensaje('m1', false, 'Hola, ¿cuándo lo puedo pasar a buscar?', 2.5), mensaje('m2', true, 'Hola. Mañana de 10 a 18.', 2),
        mensaje('m3', false, 'Perfecto. ¿Viene con las mechas?', 1)],
      2000000000003: [mensaje('m4', false, 'Llegó todo bien, gracias.', 150)]
    };
    const falla = que => { if (fallas.has(que)) throw new Error('Falla simulada del demo'); };
    return async function demo(ruta, cuerpo) {
      const charla = /^\/api\/ventas\/(\d+)\/mensajes$/.exec(ruta);
      if (charla) {
        falla('mensajes');
        return { mensajes: [...(charlas[charla[1]] || [])], bloqueo: charla[1] === '2000000000004' ? 'blocked_by_cancelled_order' : null, incompleto: false };
      }
      const envio = /^\/api\/ventas\/(\d+)\/mensaje$/.exec(ruta);
      if (envio) {
        falla('enviar');
        const texto = limpiarMensaje(cuerpo?.texto);
        if (errorDeMensaje(texto)) throw Object.assign(new Error(errorDeMensaje(texto)), { status: 400 });
        (charlas[envio[1]] ||= []).push(mensaje(`demo-${ahora()}`, true, texto, 0));
        return { ok: true };
      }
      falla('ventas');
      const desde = Number(new URLSearchParams(ruta.split('?')[1]).get('desde')) || 0;
      const [primera, segunda] = paginas();
      return desde ? { ventas: segunda, siguiente: null } : { ventas: primera, siguiente: 20 };
    };
  }

  const api = { MAX_MENSAJE, limpiarMensaje, errorDeMensaje, estadoDeVenta, resumenDeVenta, sumarVentas, crearVentas, crearDemo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.VentasML = api;
})(typeof window !== 'undefined' ? window : globalThis);
