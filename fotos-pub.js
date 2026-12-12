/* "Cambiar fotos" de una publicación que ya está en MercadoLibre (el diálogo que se abre desde el panel): ver las que
   tiene, sumar, sacar, reordenar (la primera es la portada) y recortar con el editor de siempre. Vive aparte de app.js
   para poder probar el código REAL con un DOM de mentira (worker/test.mjs): todo lo que toca entra por `d`. Se carga en
   el navegador como `FotosPublicadas` y en los tests con require.

   Nada sale sin ver cómo quedan y tocar «Sí, cambiar las fotos». Primero se suben las nuevas: si una falla no se toca
   ninguna publicación. Una publicación nunca queda sin fotos. */
(function (raiz) {
  'use strict';

  const MINIMO_MAX = 6;   // si MercadoLibre no dice cuántas admite la categoría
  const LADO = 1200;

  /** El id de MercadoLibre de una foto de la lista, o null si hay que subirla (es nueva o se editó). */
  const idDe = f => f.id || (f.idML && f.dataUrl === f.bajada ? f.idML : null);
  const iguales = (a, b) => a.length === b.length && a.every((x, i) => x !== null && x === b[i]);

  /**
   * A cuáles se les puede poner el cambio: todas, las de un color (si hay talles de varios colores) o una sola.
   * [{ clave, texto, ids }]
   */
  function alcancesDeFotos(items, rotulo) {
    if (items.length < 2) return [{ clave: 'todos', texto: 'Esta publicación', ids: items.map(i => i.id) }];
    const colores = [...new Set(items.map(i => i.color).filter(Boolean))];
    const porColor = colores.length > 1
      ? colores.map(c => ({ clave: `color:${c}`, texto: `Color ${c}`, ids: items.filter(i => i.color === c).map(i => i.id) })) : [];
    // Si cada color es una sola publicación (no hay talles), ya está cada una como «Solo …».
    const agrupa = porColor.some(g => g.ids.length > 1);
    return [
      { clave: 'todos', texto: `Todas (${items.length})`, ids: items.map(i => i.id) },
      ...(agrupa ? porColor.map(g => ({ ...g, texto: `${g.texto} (${g.ids.length})` })) : []),
      ...items.map(i => ({ clave: i.id, texto: `Solo ${rotulo(i)}`, ids: [i.id] }))
    ];
  }

  /** De entrada: lo que diga «Aplicar a» si es una sola; con varios colores, el primero (no pisar las fotos de los otros). */
  function alcanceInicial(alcances, items, delPanel) {
    if (alcances.some(a => a.clave === delPanel) && delPanel !== 'todos') return delPanel;
    const colores = new Set(items.map(i => i.color).filter(Boolean));
    if (colores.size < 2) return 'todos';
    return (alcances.find(a => a.clave.startsWith('color:')) || alcances.find(a => a.clave === items[0].id) || alcances[0]).clave;
  }

  /**
   * `d`: $, crear(etiqueta), api, toast, pub (el estado del panel), items() → [{ id, talle, color }], alcancePanel(),
   * rotuloDe, opcion(texto, valor), escalar(url, lado, calidad), bajarFoto(url), abrirEditor(i, destino),
   * aplicarEnCadaItem, textoResultado, alGuardar(registroId, miniatura).
   */
  function crearFotosPublicadas(d) {
    const { $, crear, api, toast, pub, rotuloDe, opcion, escalar, bajarFoto, abrirEditor, aplicarEnCadaItem, textoResultado, alGuardar } = d;

    let reg = null;         // la publicación abierta
    let items = [];
    let alcances = [];
    let porItem = {};       // id → las fotos que tiene hoy en MercadoLibre [{ id, url }]
    let lista = [];         // cómo van quedando
    let base = [];          // los ids de las que había al empezar
    let max = MINIMO_MAX;
    let vuelta = 0;
    let cargando = false;
    let ocupado = false;    // trayendo o preparando una foto
    let enviando = false;
    let aConfirmar = null;  // lo que se está mostrando para confirmar
    let descartar = false;  // ya se avisó que cerrar descarta lo cambiado
    let aviso = null;       // { tipo, texto }

    const rotulo = i => rotuloDe(i) || i.id;
    const rotuloPorId = id => { const i = items.find(x => x.id === id); return i ? rotulo(i) : id; };
    const clave = () => $('fotospub-alcance').value || 'todos';
    const destinos = () => (alcances.find(a => a.clave === clave()) || alcances[0])?.ids || [];
    const idsDeHoy = id => (porItem[id] || []).map(f => f.id);
    const hayCambios = () => !iguales(lista.map(idDe), base);
    const sinGuardar = () => $('fotospub').open && (enviando || hayCambios());
    /** ¿A alguna de las elegidas le cambiaría algo? */
    const hayQueEnviar = () => lista.length > 0 && destinos().some(id => !iguales(lista.map(idDe), idsDeHoy(id)));
    const distintas = () => new Set(destinos().map(id => (porItem[id] ? idsDeHoy(id).join() : '?'))).size > 1;

    function tocada() { aConfirmar = null; descartar = false; aviso = null; }

    /** La lista vuelve a ser la de la primera de las elegidas que se pudo leer. Si ninguna se pudo, queda vacía:
     *  poner las de otra (por ejemplo de otro color) sería ofrecer cambiarlas por fotos que no son suyas. */
    function cargarLista() {
      const ref = destinos().find(id => porItem[id]?.length);
      lista = (porItem[ref] || []).map(f => ({ id: f.id, idML: f.id, dataUrl: f.url }));
      base = lista.map(f => f.id);
    }

    function foto(f, i, conBotones) {
      const li = crear('li');
      const img = crear('img');
      img.src = f.dataUrl;
      img.alt = `Foto ${i + 1}`;
      const rotuloFoto = crear('small');
      rotuloFoto.textContent = i === 0 ? 'Portada' : `Foto ${i + 1}`;
      li.append(img, rotuloFoto);
      if (!conBotones) return li;
      const boton = (texto, etiqueta, alTocar, apagado = false) => {
        const b = crear('button');
        b.type = 'button';
        b.textContent = texto;
        b.title = etiqueta;
        b.setAttribute('aria-label', etiqueta);
        b.disabled = apagado || enviando || ocupado;
        b.onclick = alTocar;
        return b;
      };
      const barra = crear('div');
      barra.className = 'fotospub-botones';
      barra.append(
        boton('◀', `Mover antes la foto ${i + 1}`, () => mover(i, i - 1), i === 0),
        boton('▶', `Mover después la foto ${i + 1}`, () => mover(i, i + 1), i === lista.length - 1),
        boton('★', `Usar la foto ${i + 1} de portada`, () => mover(i, 0), i === 0),
        boton('Recortar 1:1', `Recortar la foto ${i + 1}`, () => recortar(i)),
        boton('Sacar', `Sacar la foto ${i + 1}`, () => sacar(i), lista.length < 2)
      );
      li.append(barra);
      return li;
    }

    function pintar() {
      if (!reg) return;
      const confirmando = !!aConfirmar;
      $('fotospub-edicion').hidden = confirmando || cargando;
      $('fotospub-confirmar').hidden = !confirmando;
      $('fotospub-alcance-caja').hidden = items.length < 2;
      $('fotospub-alcance').disabled = enviando || ocupado;
      $('fotospub-distintas').hidden = cargando || !distintas();
      $('fotospub-lista').replaceChildren(...lista.map((f, i) => foto(f, i, true)));
      $('fotospub-cuantas').textContent = `${lista.length} de ${max}`;
      $('fotospub-archivos').disabled = enviando || ocupado || lista.length >= max;
      $('fotospub-revisar').disabled = enviando || ocupado || !hayQueEnviar();
      if (confirmando) {
        const nombres = aConfirmar.ids.map(rotuloPorId);
        $('fotospub-para').textContent = items.length > 1 ? `Así van a quedar en: ${nombres.join(', ')}.` : 'Así van a quedar:';
        $('fotospub-como-quedan').replaceChildren(...aConfirmar.fotos.map((f, i) => foto(f, i, false)));
      }
      $('fotospub-volver').disabled = enviando;
      $('fotospub-enviar').disabled = enviando;
      $('fotospub-enviar').textContent = enviando ? 'Enviando…' : 'Sí, cambiar las fotos';
      const texto = cargando ? 'Buscando las fotos en MercadoLibre…' : aviso?.texto || '';
      $('fotospub-aviso').hidden = !texto;
      $('fotospub-aviso').className = `avisos${aviso?.tipo && !cargando ? ` ${aviso.tipo}` : ''}`;
      const p = crear('p');
      p.textContent = texto;
      $('fotospub-aviso').replaceChildren(p);
    }

    async function abrir() {
      const r = pub.reg;
      if (!r) return;
      if (enviando) {
        // Se cerró a la fuerza mientras enviaba: en la misma publicación se vuelve a mostrar; en otra, no son sus fotos.
        if (r.id === reg.id) $('fotospub').showModal();
        else toast('Todavía se están enviando las fotos de otra publicación. Esperá un momento y probá de nuevo.');
        return;
      }
      const propios = d.items();
      if (!propios.length) { toast('Esta publicación no tiene id de MercadoLibre guardado. Tocá Actualizar y probá de nuevo.'); return; }
      const mia = ++vuelta;
      reg = r;
      items = propios;
      alcances = alcancesDeFotos(items, rotulo);
      porItem = {};
      lista = [];
      base = [];
      max = MINIMO_MAX;
      cargando = true;
      ocupado = false;
      tocada();
      const sel = $('fotospub-alcance');
      sel.replaceChildren(...alcances.map(a => opcion(a.texto, a.clave)));
      sel.value = alcanceInicial(alcances, items, d.alcancePanel());
      $('fotospub').showModal();
      pintar();
      try {
        const res = await api(`/api/fotos?ids=${items.map(i => i.id).join(',')}`);
        if (mia !== vuelta) return;
        porItem = res.items || {};
        cargando = false;
        cargarLista();
        max = res.max || Math.max(MINIMO_MAX, lista.length);
        if (res.fallaron?.length) aviso = { tipo: 'error', texto: `No pude leer las fotos de: ${res.fallaron.map(f => rotuloPorId(f.id)).join(', ')}.` };
        else if (!lista.length) aviso = { tipo: 'error', texto: 'MercadoLibre no devolvió ninguna foto. Cerrá y probá de nuevo.' };
      } catch (e) {
        if (mia !== vuelta) return;
        cargando = false;
        aviso = { tipo: 'error', texto: `No se pudieron traer las fotos: ${e.message}` };
      }
      pintar();
    }

    /** Cambió a cuáles va: sin cambios se muestran las de esas; con cambios se conservan los cambios. */
    function alCambiarAlcance() {
      if (enviando || cargando) return;
      const editadas = hayCambios();
      tocada();
      if (!editadas) {
        cargarLista();
        if (!lista.length) aviso = { tipo: 'error', texto: 'No pude leer las fotos de lo que elegiste. Cerrá y probá de nuevo.' };
      }
      else aviso = { tipo: '', texto: 'Dejé las fotos como las venías armando: van a ir a lo que elegiste ahora.' };
      pintar();
    }

    function mover(de, a) {
      if (enviando || ocupado || a < 0 || a >= lista.length || de === a) return;
      tocada();
      lista.splice(a, 0, ...lista.splice(de, 1));
      pintar();
    }

    function sacar(i) {
      if (enviando || ocupado) return;
      if (lista.length < 2) { aviso = { tipo: 'error', texto: 'La publicación no puede quedar sin fotos: primero agregá otra.' }; pintar(); return; }
      tocada();
      lista.splice(i, 1);
      pintar();
    }

    /** Las que están en MercadoLibre se bajan recién para editarlas; si no se editan, siguen siendo las mismas. */
    async function recortar(i) {
      const f = lista[i];
      if (!f || enviando || ocupado) return;
      const mia = vuelta;
      if (!/^data:/.test(f.dataUrl)) {
        ocupado = true;
        aviso = { tipo: '', texto: 'Trayendo la foto…' };
        pintar();
        try {
          const dataUrl = await bajarFoto(f.dataUrl);
          if (mia !== vuelta) return;
          f.dataUrl = f.bajada = dataUrl;
          aviso = null;
        } catch (e) {
          if (mia !== vuelta) return;
          aviso = { tipo: 'error', texto: `No se pudo traer la foto para editarla: ${e.message}` };
          ocupado = false;
          pintar();
          return;
        }
        ocupado = false;
        pintar();
      }
      const donde = lista.indexOf(f);
      if (donde < 0 || !$('fotospub').open) return;
      await abrirEditor(donde, { fotos: () => lista, aspecto: '1', cambiaron: () => { tocada(); pintar(); } });
    }

    async function agregar(archivos) {
      if (enviando || ocupado || cargando || !archivos.length) return;
      const mia = vuelta;
      ocupado = true;
      tocada();
      pintar();
      let malas = 0, sobran = 0;
      for (const a of archivos) {
        if (lista.length >= max) { sobran++; continue; }
        const url = d.urlDe(a);
        try {
          const { dataUrl } = await escalar(url, LADO, 0.85);
          if (mia !== vuelta) return;
          lista.push({ dataUrl });
        } catch { malas++; }
        finally { d.soltarUrl(url); }
      }
      if (mia !== vuelta) return;
      ocupado = false;
      const notas = [malas ? `${malas === 1 ? 'Una foto no se pudo leer' : `${malas} fotos no se pudieron leer`}.` : '',
        sobran ? `Entran hasta ${max}: ${sobran === 1 ? 'una quedó afuera' : `${sobran} quedaron afuera`}.` : ''].filter(Boolean);
      if (notas.length) aviso = { tipo: 'error', texto: notas.join(' ') };
      pintar();
    }

    /** Primer paso: mostrar cómo quedan y a cuáles. Acá no se envía nada. */
    function revisar() {
      if (enviando || ocupado || cargando || !hayQueEnviar()) return;
      aviso = null;
      aConfirmar = { fotos: [...lista], ids: destinos() };
      pintar();
    }

    function volver() {
      if (enviando) return;
      aConfirmar = null;
      pintar();
    }

    /** Segundo paso, el único que escribe: sube las nuevas y recién con todas arriba cambia, de a una publicación. */
    async function enviar() {
      const pedido = aConfirmar;
      if (!pedido || enviando || !pedido.fotos.length) return;
      enviando = true;
      pub.ocupado = true;
      const r = reg;
      aviso = { tipo: '', texto: 'Subiendo las fotos nuevas…' };
      pintar();
      try {
        const ids = [];
        for (const [i, f] of pedido.fotos.entries()) {
          let id = idDe(f) || (f.subidaDe === f.dataUrl ? f.subida : null);   // lo ya subido no se sube otra vez
          if (!id) {
            try {
              id = (await api('/api/fotos/subir', { dataUrl: f.dataUrl })).id;
              if (!id) throw new Error('MercadoLibre no devolvió la foto.');
            } catch (e) {
              aConfirmar = null;
              aviso = { tipo: 'error', texto: `No se pudo subir la foto ${i + 1}: ${e.message.replace(/\.?$/, '.')} No se cambió ninguna publicación.` };
              return;
            }
            f.subida = id;
            f.subidaDe = f.dataUrl;
          }
          ids.push(id);
        }
        if (!ids.length) return;
        const cambiar = pedido.ids.filter(id => !iguales(ids, idsDeHoy(id)));
        const rotulos = Object.fromEntries(items.map(i => [i.id, rotulo(i)]));
        aviso = { tipo: '', texto: 'Cambiando las fotos…' };
        pintar();
        const { hechos, fallos } = await aplicarEnCadaItem(cambiar, rotulos, id => api(`/api/publicaciones/${id}`, { accion: 'fotos', fotos: ids }));
        const texto = textoResultado('fotos', cambiar.length, fallos);
        aConfirmar = null;
        aviso = { tipo: fallos.length ? 'error' : 'ok', texto };
        for (const h of hechos) porItem[h.id] = ids.map((id, i) => ({ id, url: pedido.fotos[i].dataUrl }));
        // La de referencia quedó así: eso ya no está sin guardar.
        if (hechos.length) {
          pedido.fotos.forEach((f, i) => {
            f.id = f.idML = ids[i];
            delete f.bajada; delete f.original; delete f.zonaOriginal;
            if (/^data:/.test(f.dataUrl)) f.bajada = f.dataUrl;
          });
          base = [...ids];
          const nuevas = pedido.fotos.map((f, i) => ({ id: ids[i], dataUrl: f.dataUrl }));
          await guardarEnElRegistro(r, nuevas, hechos.map(h => h.id));
        }
        toast(texto);
      } finally {
        enviando = false;
        pub.ocupado = false;
        pintar();
      }
    }

    /**
     * El registro de la app queda con las fotos nuevas (si no, «Republicar» llevaría las viejas) cuando las tienen todas;
     * la miniatura del historial, cuando cambió la principal. Es un extra: en MercadoLibre ya está.
     */
    async function guardarEnElRegistro(r, nuevas, cambiadas) {
      const todas = items.every(i => iguales(nuevas.map(f => f.id), idsDeHoy(i.id)));
      const principal = cambiadas.includes(items[0].id);
      if (!todas && !principal) return;
      try {
        const cambios = {};
        if (principal) {
          const portada = nuevas[0].dataUrl;
          cambios.thumb = /^data:/.test(portada) ? await escalar(portada, 160, 0.7).then(m => m.dataUrl) : portada;
        }
        const ficha = pub.reg === r ? pub.ficha : null;
        if (todas) {
          cambios.fotos = nuevas.slice(0, MINIMO_MAX);
          // Qué fotos eran de cada color apuntaba a las de antes: ahora son las mismas para todos.
          if (ficha?.publicacion?.talles?.some(v => v?.fotos)) {
            cambios.publicacion = { ...ficha.publicacion, talles: ficha.publicacion.talles.map(({ fotos, ...v }) => v) };
          }
        }
        await api(`/api/registros/${r.id}`, cambios, 'PUT');
        if (ficha && cambios.publicacion) ficha.publicacion = cambios.publicacion;
        if (cambios.thumb) alGuardar(r.id, cambios.thumb);
      } catch { /* en MercadoLibre ya quedaron; solo la copia de la app queda con las anteriores */ }
    }

    /** ¿Se puede cerrar? Mientras envía no; con cambios sin enviar, recién al segundo intento. */
    function puedeCerrar() {
      if (enviando) { aviso = { tipo: '', texto: 'Esperá a que termine de enviar.' }; pintar(); return false; }
      if (hayCambios() && !descartar) {
        descartar = true;
        aviso = { tipo: 'error', texto: 'Hay cambios en las fotos sin enviar. Tocá la ✕ otra vez para descartarlos.' };
        pintar();
        return false;
      }
      return true;
    }

    function cerrar() {
      if (!puedeCerrar()) return;
      vuelta++;
      lista = [];
      base = [];
      aConfirmar = null;
      $('fotospub').close();
    }

    /** Esc o "atrás": con la confirmación a la vista vuelve a editar; si no, como la ✕. */
    function alCancelar(evento) {
      if (aConfirmar && !enviando) { evento.preventDefault(); volver(); return; }
      if (!puedeCerrar()) { evento.preventDefault(); return; }
      vuelta++;
      lista = [];
      base = [];
    }

    return { abrir, alCambiarAlcance, mover, sacar, recortar, agregar, revisar, volver, enviar, cerrar, alCancelar, sinGuardar };
  }

  const api = { crearFotosPublicadas, alcancesDeFotos, alcanceInicial, idDe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.FotosPublicadas = api;
})(typeof window !== 'undefined' ? window : globalThis);
