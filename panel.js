/* Panel de una publicación (el diálogo que se abre desde el historial): precio, stock, descripción, pausar, reactivar,
   marcar vendida, a qué talles va cada cambio ("Aplicar a") y los costos propios (solo en la app).
   Vive aparte de app.js para poder probar el código REAL con un DOM de mentira (worker/test.mjs): todo lo que toca
   (el DOM, la API, el estado `pub`, el historial) entra por `d`. Se carga en el navegador como `crearPanelPublicacion`
   y en los tests con require. */
(function (raiz) {
  'use strict';

  function crearPanelPublicacion(d) {
    const { pub, $, api, toast, miles, ESTADOS, historialVista, cargarSeguimiento, dibujarTalles, dibujarHistorial, dibujarPreguntas,
      rotuloDe, opcion, idsDeAlcance, aplicarEnCadaItem, textoResultado, parsearMonto, montoTexto = v => (Number(v) > 0 ? String(v) : '') } = d;
    const ahora = d.ahora || Date.now;
    const extras = d.extras || {};   // lo que cuelga del panel y vive aparte (fotos, talle por talle): alAbrir(), alCambiar() y sinGuardar()
    const MS_CONFIRMAR = 6000;

    const rotuloDeItem = i => rotuloDe(i) || i.id;

    /* ---- "Marcar vendida": cierra para siempre, se confirma tocando dos veces seguidas ---- */
    let armada = null;      // cuándo se tocó la primera vez (null = sin confirmación pendiente)
    let reloj = null;
    function desarmarVendida() {
      armada = null;
      if (reloj != null) { clearTimeout(reloj); reloj = null; }
      $('pub-vendida').textContent = 'Marcar vendida';
    }
    function tocarVendida() {
      if (armada != null && ahora() - armada < MS_CONFIRMAR) {
        desarmarVendida();
        return accion('vendida');
      }
      armada = ahora();
      const n = idsDelPanel().length;
      $('pub-vendida').textContent = n > 1 ? `¿Seguro? Tocá otra vez para cerrar los ${n} talles` : '¿Seguro? Tocá otra vez para cerrarla';
      if (reloj != null) clearTimeout(reloj);
      reloj = setTimeout(desarmarVendida, MS_CONFIRMAR);
      reloj?.unref?.();
    }

    /* ---- precio y stock a VARIOS talles: se confirma (cada talle puede tener su propio valor y esto los iguala) ---- */
    let pendiente = null;   // { clave, t }: el cambio que ya se pidió una vez y espera el segundo toque
    function pedirCambio(nombre, datos = {}) {
      const ids = idsDelPanel();
      if (ids.length > 1 && (nombre === 'precio' || nombre === 'stock')) {
        // La clave incluye el valor y los talles: si se cambia cualquiera de los dos, hay que confirmar de nuevo.
        const clave = `${nombre}|${ids.join(',')}|${JSON.stringify(datos)}`;
        if (pendiente && pendiente.clave === clave && ahora() - pendiente.t < MS_CONFIRMAR) {
          pendiente = null;
          return accion(nombre, datos);
        }
        pendiente = { clave, t: ahora() };
        toast(`Esto deja ${nombre === 'precio' ? 'el precio' : 'el stock'} de los ${ids.length} talles en el mismo valor, y pisa el que tenga cada uno. Tocá otra vez para confirmar.`);
        return Promise.resolve();
      }
      pendiente = null;
      return accion(nombre, datos);
    }

    /* ---- qué ítems hay y a cuáles va un cambio ---- */

    /** Los ítems de la publicación abierta: los del registro completo o, si no cargó, los que anota el historial y, si no,
     *  los del seguimiento ([] con una sola). */
    function itemsDelPanel() {
      if (pub.items.length > 1) return pub.items;
      const anotados = pub.reg?.mlItems || [];
      if (anotados.length > 1) return anotados.map(i => ({ id: i.id, talle: i.talle, color: i.color }));
      const talles = pub.seg?.talles || [];
      return talles.length > 1 ? talles.map(t => ({ id: t.id, talle: t.talle, color: t.color })) : [];
    }
    /** A qué ítems va lo que se cambia: lo que dice el selector "Aplicar a" (por defecto, todos los talles). */
    function idsDelPanel() {
      return idsDeAlcance(itemsDelPanel(), $('pub-alcance').value, pub.seg?.mlId || pub.reg?.mlId);
    }

    /* ---- lo escrito y no guardado ---- */
    const COSTOS = ['costo', 'costo-envio'];   // se guardan en el registro de la app, no en MercadoLibre
    const cargado = {};     // por campo, lo que puso la app o lo último que se guardó: si difiere, hay algo sin guardar
    function cargar(campo, valor) {
      $(`pub-${campo}`).value = valor;
      cargado[campo] = $(`pub-${campo}`).value;   // como lo deja el navegador (un textarea cambia los saltos de línea)
    }
    /** Cómo quedaría un valor en el campo, sin ponerlo (lo escrito no se toca). */
    const comoEnCampo = valor => String(valor).replace(/\r\n?/g, '\n');
    const sinGuardar = () => ['precio', 'stock', 'descripcion', ...COSTOS].some(c => $(`pub-${c}`).value !== cargado[c]) || !!extras.sinGuardar?.();

    let apertura = 0;       // cuántas veces se abrió el panel: distingue una reapertura de la misma publicación
    let guardandoDe = null; // la publicación cuya descripción está yendo a MercadoLibre
    let subida = null;      // la descripción guardada desde que se abrió: una ficha que llegue después trae la anterior

    /* ---- el cartel de avisos ---- */
    /* El panel es un diálogo modal y tapa lo que quede afuera: mientras está abierto, el cartel vive adentro. */
    let casaDelCartel = null;   // dónde está cuando el panel está cerrado
    function meterCartel() {
      const panel = $('pub'), cartel = $('toast');
      if (!casaDelCartel) {
        casaDelCartel = cartel.parentNode;
        // "close" llega un rato después de cerrar: si para entonces ya se reabrió, el cartel se queda adentro.
        panel.addEventListener('close', () => { if (!panel.open) casaDelCartel.append(cartel); });
      }
      panel.append(cartel);
    }

    /* ---- pintar ---- */

    function pintarTalles() {
      dibujarTalles($('pub-talles'), pub.items, pub.seg?.talles || []);
      $('pub-talles-caja').hidden = pub.items.length < 2;
      const sel = $('pub-alcance');
      const elegido = sel.value;
      const opciones = [opcion(`Todos los talles (${pub.items.length})`, 'todos'), ...pub.items.filter(i => i.id).map(i => opcion(`Solo ${rotuloDeItem(i)}`, i.id))];
      sel.replaceChildren(...opciones);
      sel.value = opciones.some(o => o.value === elegido) ? elegido : 'todos';
      if (sel.value !== elegido) desarmarVendida();   // cambió a qué talles va "vendida": la confirmación ya no vale
    }

    function pintar() {
      const s = pub.seg;
      const est = s?.estado || 'publicada';
      $('pub-resumen').textContent = [
        ESTADOS[est] || est,
        s?.visitas != null ? `${s.visitas} ${s.visitas === 1 ? 'visita' : 'visitas'}` : '',
        s?.vendidas ? `${s.vendidas} ${s.vendidas === 1 ? 'vendida' : 'vendidas'}` : '',
        s?.talles?.length > 1 ? `${s.talles.length} talles` : ''
      ].filter(Boolean).join(' · ');
      const cerrada = est === 'vendida' || est === 'finalizada';
      // Con varios talles el estado de arriba es el del más vivo: si alguno quedó pausado (por ejemplo tras un "reactivar"
      // que falló en uno), "Reactivar" tiene que seguir a mano aunque el agregado diga "activa".
      const hayPausados = (s?.talles || []).some(t => t.estado === 'pausada');
      $('pub-pausar').hidden = !(est === 'activa' || est === 'publicada' || est === 'en_revision');
      $('pub-reactivar').hidden = !(est === 'pausada' || hayPausados);
      $('pub-vendida').hidden = cerrada;
      $('pub-cerrada').hidden = !cerrada;
      $('pub-republicar-caja').hidden = !cerrada;
      for (const id of ['pub-precio', 'pub-precio-guardar', 'pub-stock', 'pub-stock-guardar', 'pub-descripcion', 'pub-descripcion-guardar', 'pub-fotos']) $(id).disabled = cerrada;
    }

    /* ---- abrir ---- */

    async function abrir(r) {
      pub.reg = r;
      pub.seg = historialVista.seguimiento[r.id] || null;
      $('pub-titulo').textContent = r.titulo;
      $('pub-ver').href = r.permalink || '#';
      $('pub-ver').hidden = !r.permalink;
      $('pub-copiar').hidden = !r.permalink;
      cargar('precio', miles(pub.seg?.precio || r.precio));
      // El stock que se muestra es el del primer ítem, no la suma de los talles; al cambiarlo se aplica a lo que se elija en "Aplicar a".
      const primero = pub.seg?.talles?.[0] || pub.seg;
      cargar('stock', primero?.disponibles ? String(primero.disponibles) : '');
      cargar('descripcion', '');
      llegaCostos(null);
      apertura++;
      subida = null;
      pub.ficha = null;
      pub.items = [];
      // Siempre se arranca en "Todos los talles": una elección vieja ("Solo 41") no puede seguir rigiendo con la caja oculta.
      $('pub-alcance').value = 'todos';
      pendiente = null;
      desarmarVendida();
      pintarTalles();
      pintar();
      extras.alAbrir?.(r);
      $('pub').showModal();
      meterCartel();
      cargarFicha(r.id);
      await cargarPreguntasDe(r.id);
    }

    /** Lo que el historial no trae: la descripción actual y los talles que salieron (del registro completo). Es un extra. */
    async function cargarFicha(registroId) {
      try {
        const reg = await api(`/api/registros/${encodeURIComponent(registroId)}`);
        if (pub.reg?.id !== registroId) return;   // mientras tanto abrieron otra
        pub.ficha = reg;
        pub.items = reg.ml?.items || [];
        pintarTalles();
        llegaCostos(reg.publicacion);
        if (subida != null) await guardarBorrador(registroId, reg, subida);   // ya se guardó otra: la que trae es la anterior
        else llegaDescripcion(reg.publicacion?.descripcion || '');
      } catch { /* sin la ficha igual se puede cambiar precio, estado y stock */ }
    }

    /**
     * Las preguntas sin responder de ESTA publicación (MercadoLibre manda las de todas y acá se filtran). La respuesta llega
     * cuando llega: si para entonces el panel se cerró o pasó a otra publicación, es de lo que ya no se ve y se descarta
     * (ni se dibuja, ni pisa la lista de la que está abierta, ni avisa de un error que ya no importa).
     */
    async function cargarPreguntasDe(registroId) {
      $('pub-preguntas').replaceChildren();
      $('pub-preguntas-vacio').hidden = true;
      $('pub-preguntas-cargando').hidden = false;
      const vigente = () => $('pub').open && pub.reg?.id === registroId;
      try {
        const { preguntas } = await api('/api/preguntas');
        if (!vigente()) return;
        pub.preguntas = preguntas.filter(q => q.registroId === registroId);
      } catch (e) {
        if (!vigente()) return;
        pub.preguntas = [];
        toast(`No se pudieron traer las preguntas: ${e.message}`);
      }
      $('pub-preguntas-cargando').hidden = true;
      dibujarPreguntas();
    }

    /**
     * Ya se contestó una pregunta (MercadoLibre la aceptó). Contestar tarda, y mientras tanto el panel pudo cerrarse o pasar a
     * otra publicación: lo que cambia es de LA publicación a la que se contestó (q.registroId), no de la que esté abierta ahora.
     * El contador del historial baja siempre, en esa publicación; la lista del panel solo se toca (y se vuelve a dibujar) si el
     * panel abierto sigue siendo esa.
     */
    function preguntaRespondida(q) {
      const seg = historialVista.seguimiento[q.registroId];
      const bajar = s => { s.preguntas = Math.max(0, (s.preguntas || 0) - 1); };
      const abierta = $('pub').open && pub.reg?.id === q.registroId;
      if (seg) bajar(seg);
      // Si el panel tiene su propia copia del seguimiento (el historial se recargó desde que se abrió), esa también.
      if (abierta && pub.seg && pub.seg !== seg) bajar(pub.seg);
      if (seg) dibujarHistorial(historialVista.registros);
      if (!abierta) return;
      pub.preguntas = pub.preguntas.filter(x => x.id !== q.id);
      dibujarPreguntas();
    }

    /** La descripción de la ficha va al campo, salvo que ya se haya escrito ahí: eso no se pisa y queda sin guardar. */
    function llegaDescripcion(texto) {
      const campo = $('pub-descripcion');
      if (campo.value === cargado.descripcion) { cargar('descripcion', texto); return; }
      cargado.descripcion = comoEnCampo(texto);
      if (texto && campo.value !== cargado.descripcion && guardandoDe !== pub.reg && $('pub').open) {
        toast('Dejé lo que escribiste en la descripción. La publicación ya tenía otra: si guardás, la reemplazás. Para verla, tocá la ✕ (lo escrito se descarta) y volvé a abrirla.');
      }
    }

    /** Los costos del registro van a sus campos (lo que ya se haya escrito ahí no se pisa). Con «Solo retiro» no hay envío. */
    function llegaCostos(publicacion) {
      const montos = { costo: publicacion?.costo, 'costo-envio': publicacion?.costoEnvio };
      for (const campo of COSTOS) {
        const texto = montoTexto(montos[campo]);
        // Al abrir (sin ficha) se vacían; cuando llega la ficha, solo si nadie escribió.
        if (!publicacion || $(`pub-${campo}`).value === cargado[campo]) cargar(campo, texto);
        else cargado[campo] = texto;
      }
      const retiro = publicacion?.envio === 'retiro';
      $('pub-costo-envio-caja').hidden = retiro;
      $('pub-costo-retiro').hidden = !retiro;
    }

    /** Guarda lo que costó y el envío en el registro de la app. En MercadoLibre no se toca nada. */
    async function guardarCostos() {
      const r = pub.reg;
      const ficha = pub.ficha;
      if (pub.ocupado) { toast('Esperá a que termine el cambio anterior.'); return; }
      if (!ficha || ficha.id !== r.id) { toast('Todavía no cargó la publicación. Esperá un momento, o cerrala y volvé a abrirla.'); return; }
      const montos = Object.fromEntries(COSTOS.map(c => [c, parsearMonto($(`pub-${c}`).value)]));
      const error = COSTOS.map(c => montos[c].error).find(Boolean);
      if (error) { toast(error); return; }
      const escrito = Object.fromEntries(COSTOS.map(c => [c, $(`pub-${c}`).value]));
      const publicacion = { ...(ficha.publicacion || {}), costo: montos.costo.valor, costoEnvio: montos['costo-envio'].valor };
      const boton = $('pub-costos-guardar');
      pub.ocupado = true;
      boton.disabled = true;
      try {
        await api(`/api/registros/${r.id}`, { publicacion }, 'PUT');
        ficha.publicacion = publicacion;
        if (pub.reg === r) {
          for (const campo of COSTOS) {
            const guardado = montoTexto(montos[campo].valor);
            if ($(`pub-${campo}`).value === escrito[campo]) $(`pub-${campo}`).value = guardado;
            cargado[campo] = guardado;
          }
        }
        toast('Costos guardados. Con eso «Ventas» calcula cuánto te queda.');
      } catch (e) {
        toast(`No se pudieron guardar los costos: ${e.message}`);
      } finally {
        pub.ocupado = false;
        boton.disabled = false;
      }
    }

    /** El borrador guardado también queda con la descripción nueva (si no, "Republicar" o reabrir mostraría la vieja). */
    async function guardarBorrador(registroId, ficha, descripcion) {
      if (!ficha?.publicacion) return;
      try { await api(`/api/registros/${registroId}`, { publicacion: { ...ficha.publicacion, descripcion } }, 'PUT'); ficha.publicacion.descripcion = descripcion; }
      catch { /* ya está en MercadoLibre; solo el borrador local queda con la anterior */ }
    }

    /* ---- cambiar ---- */

    /**
     * Precio, stock, descripción, pausar, reactivar o vendida: va a MercadoLibre y se refleja en el historial sin recargar.
     * Con varios talles va a todos (o al elegido), uno por uno. Todo lo que hace falta de ESTA publicación se toma antes de
     * esperar a MercadoLibre: si mientras tanto el panel pasó a otra, nada de lo de acá se vuelca sobre la otra.
     */
    async function accion(nombre, datos = {}) {
      const r = pub.reg;
      if (pub.ocupado) { toast('Esperá a que termine el cambio anterior.'); return; }
      const mlId = pub.seg?.mlId || r.mlId;
      const seg = pub.seg;          // el seguimiento de esta publicación
      const ficha = pub.ficha;      // y su ficha (borrador)
      const ids = idsDelPanel();
      if (!ids.length) { toast('Esta publicación no tiene id de MercadoLibre guardado. Tocá Actualizar y probá de nuevo.'); return; }
      const items = itemsDelPanel();
      const rotulos = Object.fromEntries(items.map(i => [i.id, rotuloDeItem(i)]));
      const varios = ids.length > 1 || !!seg?.talles;
      const abierta = () => pub.reg === r;   // el panel sigue en esta publicación
      const vez = apertura;
      const campo = nombre === 'stock' || nombre === 'descripcion' ? $(`pub-${nombre}`) : null;   // el que se reemplaza con lo que vuelve
      const escrito = campo?.value;   // lo que decía al mandarlo
      let volvio = null;              // y cómo quedó guardado
      // El "Deshacer" del cartel vive adentro del panel pero no es un cambio: no se bloquea.
      const botones = [...$('pub').querySelectorAll('button')].filter(b => b.id !== 'toast-accion');
      pub.ocupado = true;
      if (nombre === 'descripcion') guardandoDe = r;
      botones.forEach(b => { b.disabled = true; });
      try {
        const { hechos, fallos } = await aplicarEnCadaItem(ids, rotulos, id => api(`/api/publicaciones/${id}`, { accion: nombre, ...datos }));
        if (!hechos.length) { toast(textoResultado(nombre, ids.length, fallos)); return; }
        const res = hechos[0].res;
        // Guardado en todo lo elegido: deja de estar pendiente. Si algo falló, lo escrito sigue haciendo falta para reintentar.
        const guardado = abierta() && !fallos.length;
        if (guardado && nombre === 'precio') cargado.precio = miles(datos.precio);
        if (campo && abierta()) {
          // Lo que volvió (ya limpio, como quedó en MercadoLibre) va al campo solo si nadie escribió ahí desde que se mandó
          // (o, si se reabrió, desde que se cargó). Si siguieron escribiendo, eso queda y está sin guardar.
          volvio = comoEnCampo((nombre === 'stock' ? res.cantidad : res.descripcion) ?? datos[nombre]);
          if (campo.value === (vez === apertura ? escrito : cargado[nombre])) campo.value = volvio;
          if (guardado) cargado[nombre] = volvio;
          if (nombre === 'descripcion') subida = volvio;
        }
        if (nombre === 'descripcion') {
          // Si la ficha llegó mientras se guardaba, es la de ahora.
          await guardarBorrador(r.id, ficha || (abierta() ? pub.ficha : null), res.descripcion);
        } else if (varios) {
          // Varios talles: los totales y el estado son de todos, así que se vuelven a pedir.
          await cargarSeguimiento(historialVista.registros, true);
          if (abierta()) {
            pub.seg = historialVista.seguimiento[r.id] || pub.seg;
            pintarTalles();
          }
        } else {
          const nuevo = { ...(seg || {}), mlId, estado: res.estado, precio: res.precio ?? seg?.precio ?? null,
            ...(res.cantidad != null ? { disponibles: res.cantidad } : {}) };
          historialVista.seguimiento[r.id] = nuevo;
          if (abierta()) pub.seg = nuevo;
          dibujarHistorial(historialVista.registros);
        }
        if (abierta()) extras.alCambiar?.();
        const despues = volvio !== null && abierta() && campo.value !== volvio;
        toast(textoResultado(nombre, ids.length, fallos) + (despues ? ' Lo que escribiste después sigue sin guardar.' : ''));
      } catch (e) {
        toast(e.message);
      } finally {
        pub.ocupado = false;
        guardandoDe = null;
        botones.forEach(b => { b.disabled = false; });
        pintar();   // pinta lo que esté abierto ahora (si pasó a otra publicación, es la de ella)
      }
    }

    /** Esc o "atrás" con un cambio en marcha: se espera, para no dejar la mitad de los talles cambiados sin que se vea. */
    function alCancelar(evento) {
      if (!pub.ocupado) return;
      evento.preventDefault();
      toast('Esperá a que termine el cambio.');
    }

    /** Se cambiaron talles uno por uno: si cambió el principal, su valor va a los campos de arriba (si nadie escribió ahí). */
    function reflejar(cambiados) {
      const principal = itemsDelPanel()[0]?.id;
      for (const c of cambiados) {
        if (c.id !== principal || $(`pub-${c.campo}`).value !== cargado[c.campo]) continue;
        cargar(c.campo, c.campo === 'precio' ? miles(c.valor) : String(c.valor));
      }
    }

    return { guardarCostos, reflejar, abrir, cargarFicha, cargarPreguntasDe, preguntaRespondida, accion, pedirCambio, itemsDelPanel, idsDelPanel, pintarTalles, pintar, tocarVendida, desarmarVendida, alCancelar, alCambiarAlcance: desarmarVendida, sinGuardar };
  }

  const api = { crearPanelPublicacion };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.crearPanelPublicacion = crearPanelPublicacion;
})(typeof window !== 'undefined' ? window : globalThis);
