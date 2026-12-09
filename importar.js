/* "Importar de MercadoLibre": el diálogo que suma al historial las publicaciones que la cuenta ya tiene y que no se
   hicieron con la app. Vive aparte de app.js para poder probar el código REAL con un DOM de mentira (worker/test.mjs):
   todo lo que toca entra por `d`. Se carga en el navegador como `ImportarML` y en los tests con require. */
(function (raiz) {
  'use strict';

  const MAX_POR_VEZ = 200;   // lo mismo que acepta el Worker (y que entra en el historial)
  const EN_VENTA = ['activa', 'en_revision', 'pausada', 'vendida', 'finalizada'];
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  /**
   * Las publicaciones → una fila por registro que se va a crear (la misma regla que agruparItems del Worker): los talles
   * y colores de una familia van juntos, y dos con el mismo talle y color van en filas separadas.
   */
  function agruparImportables(publicaciones) {
    const rango = p => { const i = EN_VENTA.indexOf(p.estado); return i < 0 ? EN_VENTA.length : i; };
    const vistos = new Set();
    const unicas = publicaciones.filter(p => !vistos.has(p.id) && vistos.add(p.id));
    const filas = new Map();   // clave → { clave, orden, items, variantes }
    for (const { p, orden } of unicas.map((p, orden) => ({ p, orden })).sort((a, b) => rango(a.p) - rango(b.p) || a.orden - b.orden)) {
      const variante = `${p.talle || ''}|${p.color || ''}`.toLowerCase();
      let clave = p.familia ? `familia:${p.familia}` : p.id;
      for (let n = 2; p.familia && filas.get(clave)?.variantes.has(variante); n++) clave = `familia:${p.familia}#${n}`;
      if (!filas.has(clave)) filas.set(clave, { clave, orden, items: [], variantes: new Set() });
      const fila = filas.get(clave);
      fila.orden = Math.min(fila.orden, orden);
      fila.variantes.add(variante);
      fila.items.push(p);
    }
    return [...filas.values()].sort((a, b) => a.orden - b.orden).map(({ clave, items }) => {
      const principal = items[0];   // la que está en venta manda
      items.sort((a, b) => rango(a) - rango(b) || String(a.talle || '').localeCompare(String(b.talle || ''), 'es', { numeric: true }));
      const precios = items.map(i => i.precio).filter(n => n > 0);
      return {
        clave, ids: items.map(i => i.id), titulo: principal.titulo, estado: principal.estado,
        miniatura: principal.miniatura || items.find(i => i.miniatura)?.miniatura || '',
        precio: precios.length ? Math.min(...precios) : 0, desde: new Set(precios).size > 1,
        variantes: items.length > 1 ? items.map(i => [i.talle, i.color].filter(Boolean).join(' ') || i.id) : []
      };
    });
  }

  function detalleDeFila(fila, { pesos, ESTADOS }) {
    return [
      `${fila.desde ? 'desde ' : ''}${pesos(fila.precio)}`,
      ESTADOS[fila.estado] || fila.estado,
      fila.variantes.length ? `${fila.variantes.length} variantes: ${fila.variantes.join(', ')}` : ''
    ].filter(Boolean).join(' · ');
  }

  /**
   * Importa en las tandas que haga falta: el Worker hace lo que le entra y devuelve el resto en `pendientes`.
   * Si falla la primera tanda, tira el error; si falla una posterior, lo hecho se informa y el resto queda como fallado.
   */
  async function importarEnTandas(ids, llamar, alAvanzar = () => {}) {
    const total = { importadas: [], yaEstaban: [], fallaron: [], sinDescripcion: [] };
    let quedan = ids;
    for (let tanda = 0; quedan.length; tanda++) {
      let r;
      try {
        r = await llamar(quedan);
      } catch (e) {
        if (!tanda) throw e;
        total.fallaron.push(...quedan.map(id => ({ id, error: e.message })));
        break;
      }
      for (const k of Object.keys(total)) total[k].push(...(r[k] || []));
      const resto = r.pendientes || [];
      if (resto.length >= quedan.length) {   // no avanzó: no se insiste para siempre
        total.fallaron.push(...resto.map(id => ({ id, error: 'No se pudo importar. Probá de nuevo.' })));
        break;
      }
      quedan = resto;
      alAvanzar(ids.length - quedan.length, ids.length);
    }
    return total;
  }

  function textoImportacion(r) {
    const partes = [r.importadas.length ? plural(r.importadas.length, 'publicación importada', 'publicaciones importadas') : 'No se importó ninguna'];
    if (r.yaEstaban.length) partes.push(`${plural(r.yaEstaban.length, 'ya estaba', 'ya estaban')} en el historial`);
    if (r.sinDescripcion.length) partes.push(`${r.sinDescripcion.length} sin descripción`);
    if (r.fallaron.length) partes.push(`${plural(r.fallaron.length, 'falló', 'fallaron')}`);
    return `${partes.join(' · ')}.`;
  }

  /**
   * Para "hacer otra igual" de una importada: sus fotos son direcciones de MercadoLibre y hay que bajarlas para poder
   * subirlas de nuevo. La que no se pueda bajar se saca, y las fotos de cada talle o color se vuelven a numerar.
   */
  async function copiarFotos(fotos, publicacion, bajar) {
    const copia = [];
    const nuevoIndice = new Map();
    let perdidas = 0, bajadas = 0;
    for (const [i, f] of (fotos || []).entries()) {
      let dataUrl = f.dataUrl;
      if (/^https?:/i.test(dataUrl || '')) {
        try { dataUrl = await bajar(dataUrl); bajadas++; }
        catch { perdidas++; continue; }
      }
      nuevoIndice.set(i, copia.length);
      copia.push(f.zona ? { dataUrl, zona: f.zona } : { dataUrl });   // el margen blanco se sigue cuidando en la copia
    }
    if (!perdidas || !publicacion?.talles?.length) return { fotos: copia, publicacion, perdidas, bajadas };
    const talles = publicacion.talles.map(v => {
      if (!v?.fotos) return v;
      const { fotos: suyas, ...sin } = v;
      const quedan = suyas.filter(i => nuevoIndice.has(i)).map(i => nuevoIndice.get(i));
      return quedan.length ? { ...sin, fotos: quedan } : sin;
    });
    return { fotos: copia, publicacion: { ...publicacion, talles }, perdidas, bajadas };
  }

  /** El diálogo. `d`: $, crear(etiqueta), api, toast, pesos, ESTADOS, alImportar (refresca el historial). */
  function crearImportador(d) {
    const { $, crear, api, toast, pesos, ESTADOS, alImportar } = d;
    let publicaciones = [];
    const elegidas = new Set();   // claves de fila
    let siguiente = null;         // dónde seguir buscando (null = no hay más)
    let reintentar = null;        // el pedido que falló
    let cargando = false;
    let ocupado = false;          // importando
    let vuelta = 0;               // cada apertura: la respuesta de una anterior no se mezcla
    let tope = false;

    const filas = () => agruparImportables(publicaciones);

    function avisar(tipo, titulo, lista = []) {
      const caja = $('importml-aviso');
      caja.hidden = !titulo;
      caja.className = `avisos${tipo ? ` ${tipo}` : ''}`;
      const p = crear('p');
      p.textContent = titulo || '';
      const ul = crear('ul');
      ul.replaceChildren(...lista.map(t => { const li = crear('li'); li.textContent = t; return li; }));
      caja.replaceChildren(p, ...(lista.length ? [ul] : []));
    }

    function pintarEleccion() {
      const todas = filas();
      const n = todas.filter(f => elegidas.has(f.clave)).length;
      $('importml-todas-caja').hidden = !todas.length;
      $('importml-todas').checked = !!todas.length && n === todas.length;
      $('importml-todas').indeterminate = n > 0 && n < todas.length;
      $('importml-todas').disabled = ocupado;
      $('importml-si').disabled = ocupado || cargando || !n;
      $('importml-si').textContent = n ? `Importar ${n}` : 'Importar';
      $('importml-mas').hidden = siguiente === null && reintentar === null;
      $('importml-mas').disabled = ocupado || cargando;
      $('importml-mas').textContent = reintentar !== null ? 'Reintentar' : 'Ver más';
    }

    function textoEstado() {
      if (cargando) return 'Buscando en MercadoLibre…';
      if (reintentar !== null) return '';
      if (!publicaciones.length) {
        if (siguiente !== null) return 'Hasta acá estaba todo en el historial. Tocá «Ver más» para seguir buscando.';
        return 'No hay nada para importar: no encontré publicaciones en tu cuenta que no estén ya en el historial.';
      }
      if (siguiente !== null && filas().some(f => f.clave.startsWith('familia:'))) return 'Hay más: si a alguna le faltan talles o colores, tocá «Ver más» antes de importarla.';
      return tope ? 'MercadoLibre solo deja recorrer las primeras 1.000 publicaciones.' : '';
    }

    function pintar() {
      $('importml-lista').replaceChildren(...filas().map(f => {
        const li = crear('li');
        const label = crear('label');
        const casilla = crear('input');
        casilla.type = 'checkbox';
        casilla.checked = elegidas.has(f.clave);
        casilla.disabled = ocupado;
        casilla.onchange = () => { casilla.checked ? elegidas.add(f.clave) : elegidas.delete(f.clave); pintarEleccion(); };
        const img = crear('img');
        img.alt = '';
        if (f.miniatura) img.src = f.miniatura;
        const texto = crear('span');
        texto.className = 'item-texto';
        const titulo = crear('strong');
        titulo.textContent = f.titulo;
        const detalle = crear('span');
        detalle.textContent = detalleDeFila(f, { pesos, ESTADOS });
        texto.append(titulo, detalle);
        label.append(casilla, img, texto);
        li.append(label);
        return li;
      }));
      $('importml-estado').textContent = textoEstado();
      pintarEleccion();
    }

    async function cargar(desde) {
      if (cargando || ocupado) return;
      const mia = vuelta;
      cargando = true;
      reintentar = null;
      avisar('', '');
      pintar();
      try {
        const r = await api(`/api/importables?desde=${desde}`);
        if (mia !== vuelta) return;
        // Si una fila ya elegida suma talles en esta tanda, sigue elegida (la clave es la de la familia).
        publicaciones = [...publicaciones, ...(r.publicaciones || [])];
        siguiente = r.siguiente ?? null;
        tope = !!r.tope;
        if (r.fallaron?.length) avisar('', `${plural(r.fallaron.length, 'publicación no se pudo leer', 'publicaciones no se pudieron leer')}.`, r.fallaron.map(f => `${f.id}: ${f.error}`));
      } catch (e) {
        if (mia !== vuelta) return;
        reintentar = desde;
        avisar('error', `No se pudo traer la lista: ${e.message}`);
      }
      cargando = false;
      pintar();
    }

    function abrir() {
      if (ocupado) { $('importml').showModal(); return; }   // se cerró a la fuerza mientras importaba: se vuelve a mostrar
      vuelta++;
      publicaciones = [];
      elegidas.clear();
      siguiente = null;
      reintentar = null;
      cargando = false;
      tope = false;
      $('importml').showModal();
      return cargar(0);
    }

    function verMas() {
      const desde = reintentar ?? siguiente;
      if (desde !== null) return cargar(desde);
    }

    function elegirTodas() {
      const marcar = $('importml-todas').checked;
      elegidas.clear();
      if (marcar) for (const f of filas()) elegidas.add(f.clave);
      pintar();
    }

    async function confirmar() {
      if (ocupado || cargando) return;
      const ids = filas().filter(f => elegidas.has(f.clave)).flatMap(f => f.ids);
      if (!ids.length) return;
      if (ids.length > MAX_POR_VEZ) { avisar('error', `Son ${ids.length} publicaciones y se importan hasta ${MAX_POR_VEZ} por vez: elegí menos.`); return; }
      const titulos = new Map(publicaciones.map(p => [p.id, [p.titulo, p.talle, p.color].filter(Boolean).join(' ')]));
      ocupado = true;
      avisar('', '');
      pintar();
      $('importml-estado').textContent = 'Importando…';
      try {
        const r = await importarEnTandas(ids, lista => api('/api/importar', { ids: lista }),
          (hechas, total) => { $('importml-estado').textContent = `Importando… ${hechas} de ${total}`; });
        const listas = new Set([...r.importadas.flatMap(i => i.ids || []), ...r.yaEstaban]);
        publicaciones = publicaciones.filter(p => !listas.has(p.id));
        const quedan = new Set(filas().map(f => f.clave));
        for (const c of [...elegidas]) if (!quedan.has(c)) elegidas.delete(c);
        toast(textoImportacion(r));
        if (r.fallaron.length) avisar('error', textoImportacion(r), r.fallaron.map(f => `${titulos.get(f.id) || f.id}: ${f.error}`));
        else $('importml').close();
      } catch (e) {
        avisar('error', `No se pudo importar: ${e.message}`);
      } finally {
        ocupado = false;
        pintar();
        alImportar();   // aunque haya fallado: algo pudo quedar guardado
      }
    }

    function cerrar() {
      if (ocupado) { toast('Esperá a que termine de importar.'); return; }
      vuelta++;
      $('importml').close();
    }

    /** Esc o "atrás" mientras importa: se espera, para que se vea cómo terminó. */
    function alCancelar(evento) {
      if (!ocupado) { vuelta++; return; }
      evento.preventDefault();
      toast('Esperá a que termine de importar.');
    }

    return { abrir, verMas, elegirTodas, confirmar, cerrar, alCancelar };
  }

  const api = { agruparImportables, detalleDeFila, importarEnTandas, textoImportacion, copiarFotos, crearImportador };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.ImportarML = api;
})(typeof window !== 'undefined' ? window : globalThis);
