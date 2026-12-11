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

  /* ---- cuánto queda de cada venta ---- */

  const SIN_PLATA = { refunded: 'Pago devuelto', charged_back: 'Contracargo', cancelled: 'Pago cancelado', rejected: 'Pago rechazado' };
  const FALTA = {
    comision: 'la comisión de MercadoLibre',
    registro: 'el producto en la app (no es de un registro)',
    costo: 'el costo del producto',
    envio: 'el costo del envío que pagás vos'
  };
  const centavos = n => Math.round(n * 100) / 100;
  const enLista = partes => (partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0] || '');

  /**
   * total − comisión de MercadoLibre − costo × cantidad − envío a cargo. Un dato que falta no se toma como cero: la venta
   * queda sin calcular y dice cuál falta. { estado: 'ok' | 'falta' | 'no-suma' }.
   */
  function gananciaDeVenta(v) {
    if (v.estado === 'cancelled') return { estado: 'no-suma', motivo: 'Venta cancelada' };
    if (SIN_PLATA[v.pago]) return { estado: 'no-suma', motivo: SIN_PLATA[v.pago] };
    const productos = v.productos || [];
    const faltan = new Set();
    const envios = new Map();   // registro → envío: se descuenta una vez por producto distinto, no por unidad
    let comision = 0;
    let costo = 0;
    if (!Number.isFinite(v.total) || !productos.length) faltan.add('el total de la venta');
    for (const [i, p] of productos.entries()) {
      if (Number.isFinite(p.comision)) comision += p.comision;
      else faltan.add(FALTA.comision);
      if (p.costo > 0) costo += p.costo * p.cantidad;
      else faltan.add(p.registroId ? FALTA.costo : FALTA.registro);
      if (v.envio === 'no_shipping') continue;   // MercadoLibre dice que no hubo envío
      if (p.costoEnvio > 0) envios.set(p.registroId || i, p.costoEnvio);
      else if (p.envioGratis) faltan.add(FALTA.envio);
    }
    if (faltan.size) return { estado: 'falta', faltan: [...faltan] };
    const envio = [...envios.values()].reduce((t, x) => t + x, 0);
    return { estado: 'ok', total: v.total, comision: centavos(comision), costo: centavos(costo), envio: centavos(envio),
      ganancia: centavos(v.total - comision - costo - envio) };
  }

  /** La línea de una venta en la lista y en su ficha. */
  function textoDeGanancia(g, pesos) {
    if (g.estado === 'no-suma') return `${g.motivo}: no suma.`;
    if (g.estado === 'falta') return `Sin calcular: falta ${enLista(g.faltan)}.`;
    return g.ganancia < 0 ? `Perdés ${pesos(-g.ganancia)}` : `Te quedan ${pesos(g.ganancia)}`;
  }
  const claseDeGanancia = g => `venta-ganancia${g.estado === 'ok' ? (g.ganancia < 0 ? ' pierde' : ' gana') : ''}`;

  /** Lo listado, sumado. Las que no se pudieron calcular se cuentan aparte: no entran como cero. */
  function totalesDeVentas(ventas) {
    const t = { listadas: ventas.length, calculadas: 0, sinCalcular: 0, noSuman: 0, vendido: 0, ganancia: 0 };
    for (const v of ventas) {
      const g = gananciaDeVenta(v);
      if (g.estado === 'no-suma') t.noSuman++;
      else if (g.estado === 'falta') t.sinCalcular++;
      else { t.calculadas++; t.vendido = centavos(t.vendido + g.total); t.ganancia = centavos(t.ganancia + g.ganancia); }
    }
    return t;
  }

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

    function pintarTotales() {
      const t = totalesDeVentas(ventas);
      $('ventas-totales').hidden = !ventas.length;
      if (!ventas.length) return;
      const cuantas = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;
      $('ventas-totales').replaceChildren(
        renglon('strong', '', !t.calculadas ? 'Cuánto te queda: todavía no se puede calcular ninguna'
          : `${t.ganancia < 0 ? `Perdés ${pesos(-t.ganancia)}` : `Te quedan ${pesos(t.ganancia)}`} de ${pesos(t.vendido)} vendidos`),
        renglon('span', '', [
          `${cuantas(t.calculadas, 'venta calculada', 'ventas calculadas')} de ${cuantas(t.listadas, 'listada', 'listadas')}`,
          t.sinCalcular ? `${t.sinCalcular} sin calcular (en cada una dice qué falta)` : '',
          t.noSuman ? `${cuantas(t.noSuman, 'cancelada o devuelta no suma', 'canceladas o devueltas no suman')}` : ''
        ].filter(Boolean).join(' · ')),
        renglon('small', '', 'No incluye impuestos ni retenciones.')
      );
    }

    function pintarLista() {
      pintarTotales();
      $('ventas-lista').replaceChildren(...ventas.map(v => {
        const r = resumenDeVenta(v, pesos);
        const li = crear('li');
        const boton = crear('button');
        boton.type = 'button';
        boton.className = 'venta';
        boton.onclick = () => abrirVenta(v);
        const g = gananciaDeVenta(v);
        boton.append(renglon('strong', '', r.titulo), renglon('span', '', r.detalle), ...(r.comprador ? [renglon('span', '', r.comprador)] : []),
          renglon('span', claseDeGanancia(g), textoDeGanancia(g, pesos)));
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

    /** En la ficha, además, de dónde sale el número. */
    function fichaDeGanancia(v) {
      const g = gananciaDeVenta(v);
      const cuenta = g.estado !== 'ok' ? '' : [`Total ${pesos(g.total)}`, `− comisión ${pesos(g.comision)}`, `− costo ${pesos(g.costo)}`,
        g.envio ? `− envío ${pesos(g.envio)}` : ''].filter(Boolean).join(' ');
      return [renglon('strong', claseDeGanancia(g), textoDeGanancia(g, pesos)), renglon('span', '', cuenta)];
    }

    const puedeResponder = () => !!actual && leida && !bloqueo;

    function pintarDetalle() {
      const v = actual;
      $('ventas-venta').replaceChildren(
        ...(v.productos || []).map(p => renglon('strong', '', `${productoCorto(p)}${p.precio === null ? '' : ` · ${pesos(p.precio)} c/u`}`)),
        renglon('span', '', [fechaVenta(v.fecha), v.total === null ? '' : `Total ${pesos(v.total)}`].filter(Boolean).join(' · ')),
        renglon('span', '', estadoDeVenta(v)),
        renglon('span', '', v.comprador ? `Compró: ${v.comprador}` : ''),
        ...fichaDeGanancia(v)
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

    /** Se tocó un aviso: abre esa venta (o la compra, si son varias juntas). La busca en las últimas páginas. */
    async function abrirEn(id) {
      const buscada = String(id || '');
      if (!/^\d{1,25}$/.test(buscada)) return;
      if (enviando) { $('ventas').showModal(); esperarEnvio(); return; }
      if ($('ventas').open && actual?.conversacion === buscada) return leyendo ? undefined : leerMensajes();
      const mia = ++vuelta;
      vueltaCharla++;
      ventas = [];
      siguiente = null;
      reintentar = null;
      cargando = false;
      leyendo = false;
      actual = null;
      aConfirmar = null;
      $('ventas').showModal();
      let desde = 0;
      for (let pagina = 0; pagina < 3 && desde !== null; pagina++) {
        await cargar(desde);
        if (mia !== vuelta || actual) return;   // mientras tanto la cerraron o tocaron otra
        const venta = ventas.find(v => v.conversacion === buscada || v.id === buscada);
        if (venta) return abrirVenta(venta);
        if (reintentar !== null) return;        // no se pudo leer: quedan el motivo y «Reintentar»
        desde = siguiente;
      }
      errorLista = 'No encontré la venta del aviso entre las últimas. Miralas en MercadoLibre.';
      pintar();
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

    return { abrir, abrirEn, verMas, abrirVenta, actualizarMensajes, volver, escribir, revisar, editar, enviar, verRegistro, cerrar, alCancelar };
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
      venta(1, 3, 'Ana Ejemplo', [producto('Taladro Percutor 500W', 45000, { registroId: registros()[0] || null, comision: 5850, costo: 22000 })], 45000),
      venta(2, 28, 'COMPRADOR.DEMO', [producto('Zapatillas Urbanas de Cuero', 38000, { variante: 'Talle: 40', cantidad: 2, comision: 9880, costo: 19000, costoEnvio: 6500, envioGratis: true })], 76000, { envio: 'shipped' }),
      venta(3, 200, 'Bruno de Prueba', [producto('Cafetera Express de 15 Bares', 95000, { comision: 12350 })], 95000, { envio: 'delivered' })
    ], [
      venta(4, 700, 'DEMO_USUARIO', [producto('Monitor 24 Pulgadas Full HD', 120000, { comision: 15600 })], 120000, { estado: 'cancelled', pago: 'refunded', envio: null })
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

  const api = { MAX_MENSAJE, limpiarMensaje, errorDeMensaje, estadoDeVenta, resumenDeVenta, sumarVentas, gananciaDeVenta, textoDeGanancia, totalesDeVentas, crearVentas, crearDemo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.VentasML = api;
})(typeof window !== 'undefined' ? window : globalThis);
