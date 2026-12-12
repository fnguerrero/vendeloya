/* "Precio y stock talle por talle", dentro del panel de una publicación con talles o colores. Vive aparte de app.js para
   poder probar el código REAL con un DOM de mentira (worker/test.mjs): todo lo que toca entra por `d`. Se carga en el
   navegador como `PorTalle` y en los tests con require.

   Se manda solo lo que cambió, después de ver el resumen y tocar «Sí, cambiar», de a uno y sin reintentar solo. No usa
   ni cambia «Aplicar a». */
(function (raiz) {
  'use strict';

  const CAMPOS = ['precio', 'stock'];
  const NOMBRE = { precio: 'precio', stock: 'stock' };
  const CERRADAS = ['vendida', 'finalizada'];
  const digitos = t => String(t ?? '').replace(/\D/g, '');
  /* Precio y stock son enteros. Una coma o un menos no se pueden descartar sin cambiar el número («1,5» pasaría a 15). */
  const sinCeros = t => String(t ?? '').trim().replace(/,0+$/, '');   // «1.500,00» es 1500
  const conSigno = t => /[,\-−]/.test(sinCeros(t));

  /**
   * Lo que cambió: [{ id, rotulo, campo, antes, despues }]. Un campo vacío o igual al de hoy no es un cambio.
   * Devuelve { cambios, error }.
   */
  function cambiosDeFilas(filas) {
    const cambios = [];
    for (const f of filas) {
      for (const campo of CAMPOS) {
        if (conSigno(f.escrito[campo])) {
          return { cambios: [], error: `${f.rotulo}: el ${NOMBRE[campo]} va en números enteros, sin decimales ni signo menos.` };
        }
        const escrito = digitos(sinCeros(f.escrito[campo]));
        if (!escrito) continue;
        const valor = Number(escrito);
        if (valor === f[campo]) continue;
        if (campo === 'precio' && !(valor > 0)) return { cambios: [], error: `${f.rotulo}: el precio tiene que ser mayor a cero.` };
        if (campo === 'stock' && (valor < 1 || valor > 999999)) {
          return { cambios: [], error: `${f.rotulo}: el stock va de 1 a 999999. Para dejar de vender, pausá o cerrá la publicación.` };
        }
        cambios.push({ id: f.id, rotulo: f.rotulo, campo, antes: f[campo], despues: valor });
      }
    }
    return { cambios, error: '' };
  }

  const textoDe = (campo, v, pesos) => (v === null || v === undefined ? 'sin dato' : campo === 'precio' ? pesos(v) : `${v} u.`);
  const lineaDeCambio = (c, pesos) => `${c.rotulo}: ${NOMBRE[c.campo]} ${textoDe(c.campo, c.antes, pesos)} → ${textoDe(c.campo, c.despues, pesos)}`;

  /**
   * `d`: $, crear(etiqueta), api, toast, pesos, miles, pub, items() → [{ id, talle, color }], rotuloDe, ESTADOS,
   * historialVista, alCambiar(registroId, cambiados) y repintarPanel().
   */
  function crearPorTalle(d) {
    const { $, crear, api, toast, pesos, miles, pub, rotuloDe, ESTADOS, historialVista, alCambiar, repintarPanel } = d;

    let reg = null;
    let filas = [];
    let vuelta = 0;
    let cargando = false;
    let cargado = false;
    let enviando = false;
    let aConfirmar = null;  // los cambios que se están mostrando
    let aviso = null;       // { tipo, texto }

    const formato = (campo, v) => (v > 0 ? (campo === 'precio' ? miles(v) : String(v)) : '');
    const sinGuardar = () => enviando || filas.some(f => CAMPOS.some(c => f.escrito[c] !== f.puesto[c]));
    const cerrada = f => CERRADAS.includes(historialVista.seguimiento[reg?.id]?.estado) || f.estado === 'finalizada';

    /** Pone lo de hoy en el campo, salvo que ahí haya algo escrito sin enviar. */
    function poner(f, campo, valor) {
      const sinTocar = f.escrito[campo] === f.puesto[campo];
      f[campo] = valor;
      f.puesto[campo] = formato(campo, valor);
      if (sinTocar) {
        f.escrito[campo] = f.puesto[campo];
        if (f.entradas) f.entradas[campo].value = f.puesto[campo];
      }
    }

    /** Los valores del seguimiento que tiene hoy la app. */
    function leerValores() {
      const talles = historialVista.seguimiento[reg?.id]?.talles || [];
      for (const f of filas) {
        const t = talles.find(x => x.id === f.id);
        f.estado = t?.estado || null;
        poner(f, 'precio', Number.isFinite(t?.precio) ? t.precio : null);
        poner(f, 'stock', Number.isFinite(t?.disponibles) ? t.disponibles : null);
      }
    }

    function armarFila(f) {
      const li = crear('li');
      const titulo = crear('strong');
      const hoy = crear('small');
      const campos = crear('div');
      campos.className = 'portalle-campos';
      f.entradas = {};
      for (const campo of CAMPOS) {
        const label = crear('label');
        const nombre = crear('span');
        nombre.textContent = campo === 'precio' ? 'Precio $' : 'Stock';
        const input = crear('input');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.autocomplete = 'off';
        input.value = f.escrito[campo];
        input.setAttribute('aria-label', `${campo === 'precio' ? 'Precio' : 'Stock'} de ${f.rotulo}`);
        input.oninput = () => {
          // Con una coma o un menos queda como se escribió (se rechaza al revisar); si no, solo los dígitos.
          if (/[,\-−]/.test(input.value)) input.value = input.value.slice(0, 16);
          else {
            const limpio = digitos(input.value).slice(0, campo === 'stock' ? 6 : 10);
            input.value = campo === 'precio' && limpio ? miles(limpio) : limpio;
          }
          f.escrito[campo] = input.value;
          aConfirmar = null;   // cambió algo: hay que volver a ver el resumen
          aviso = null;
          pintar();
        };
        f.entradas[campo] = input;
        label.append(nombre, input);
        campos.append(label);
      }
      li.append(titulo, hoy, campos);
      f.nodos = { li, titulo, hoy };
      return li;
    }

    function pintar() {
      for (const f of filas) {
        if (!f.nodos) continue;
        f.nodos.titulo.textContent = [f.rotulo, f.estado ? ESTADOS[f.estado] || f.estado : ''].filter(Boolean).join(' · ');
        f.nodos.hoy.textContent = `Hoy: ${textoDe('precio', f.precio, pesos)} · ${textoDe('stock', f.stock, pesos)}`;
        for (const c of CAMPOS) f.entradas[c].disabled = enviando || cerrada(f);
      }
      $('portalle-estado').textContent = cargando ? 'Preguntándole a MercadoLibre cómo está cada uno…' : '';
      $('portalle-actualizar').hidden = cargando || cargado || !aviso;
      const { cambios } = cambiosDeFilas(filas);
      $('portalle-revisar').hidden = !!aConfirmar || !cargado;
      $('portalle-revisar').disabled = enviando || !filas.some(f => CAMPOS.some(c => f.escrito[c] !== f.puesto[c]));
      $('portalle-confirmar').hidden = !aConfirmar;
      $('portalle-resumen').replaceChildren(...(aConfirmar || []).map(c => {
        const li = crear('li');
        li.textContent = lineaDeCambio(c, pesos);
        return li;
      }));
      $('portalle-volver').disabled = enviando;
      $('portalle-enviar').disabled = enviando;
      $('portalle-enviar').textContent = enviando ? 'Enviando…' : cambios.length > 1 ? `Sí, cambiar (${cambios.length})` : 'Sí, cambiar';
      const caja = $('portalle-aviso');
      caja.hidden = !aviso;
      caja.className = `avisos${aviso?.tipo ? ` ${aviso.tipo}` : ''}`;
      const p = crear('p');
      p.textContent = aviso?.texto || '';
      caja.replaceChildren(p);
    }

    /** Se abrió el panel (de esta u otra publicación): la tabla arranca cerrada y sin nada escrito. */
    function reiniciar() {
      // Mientras envía, la tabla solo se conserva si es la misma publicación (en otra mostraría precios que no son suyos).
      if (enviando && pub.reg?.id === reg?.id) return;
      vuelta++;
      reg = null;
      filas = [];
      cargando = false;
      cargado = false;
      aConfirmar = null;
      aviso = null;
      $('portalle').open = false;
      $('portalle-filas').replaceChildren();
      pintar();
    }

    /** Al desplegar la tabla (o con «Reintentar»): se pide el seguimiento nuevo, con la ruta de siempre. */
    async function cargar() {
      const r = pub.reg;
      if (!r || cargando || enviando || (cargado && reg === r)) return;
      const mia = ++vuelta;
      reg = r;
      cargando = true;
      cargado = false;
      aviso = null;
      filas = [];
      $('portalle-filas').replaceChildren();
      pintar();
      try {
        const res = await api('/api/seguimiento?forzar=1');
        if (mia !== vuelta) return;
        const nuevo = res.registros?.[r.id];
        if (!nuevo?.talles) throw new Error('MercadoLibre no devolvió los talles.');
        historialVista.seguimiento[r.id] = nuevo;
        if (pub.reg === r) pub.seg = nuevo;
        filas = d.items().filter(i => i.id).map(i => ({ id: i.id, rotulo: rotuloDe(i) || i.id, estado: null, precio: null, stock: null,
          escrito: { precio: '', stock: '' }, puesto: { precio: '', stock: '' } }));
        leerValores();
        $('portalle-filas').replaceChildren(...filas.map(armarFila));
        cargado = true;
      } catch (e) {
        if (mia !== vuelta) return;
        aviso = { tipo: 'error', texto: `No se pudo traer cómo está cada talle: ${e.message}` };
      }
      cargando = false;
      pintar();
    }

    /** Se cambió algo desde el resto del panel: se actualiza lo de hoy sin pisar lo escrito. */
    function refrescar() {
      if (!cargado || enviando || pub.reg !== reg) return;
      aConfirmar = null;
      leerValores();
      pintar();
    }

    /** Primer paso: el resumen. Acá no se envía nada. */
    function revisar() {
      if (enviando || !cargado) return;
      const { cambios, error } = cambiosDeFilas(filas);
      aviso = error ? { tipo: 'error', texto: error } : !cambios.length ? { tipo: '', texto: 'No hay ningún cambio: todo está igual que hoy.' } : null;
      aConfirmar = !error && cambios.length ? cambios : null;
      pintar();
    }

    function volver() {
      if (enviando) return;
      aConfirmar = null;
      pintar();
    }

    /** Segundo paso, el único que escribe: exactamente lo del resumen, de a uno. */
    async function enviar() {
      const cambios = aConfirmar;
      const r = reg;
      if (!cambios || enviando || pub.reg !== r) return;
      if (pub.ocupado) { aviso = { tipo: 'error', texto: 'Esperá a que termine el cambio anterior.' }; pintar(); return; }
      aConfirmar = null;
      enviando = true;
      pub.ocupado = true;
      // Como el resto del panel: mientras va, no se puede cerrar ni tocar otra cosa.
      const botones = [...$('pub').querySelectorAll('button')].filter(b => b.id !== 'toast-accion');
      aviso = { tipo: '', texto: 'Enviando…' };
      pintar();
      botones.forEach(b => { b.disabled = true; });
      const fallos = [];
      let sinRespuesta = false;   // con un corte no se sabe si el cambio llegó
      const cambiados = [];
      const enviadas = filas;   // si mientras tanto se abre otra publicación, la tabla se vacía
      for (const [n, c] of cambios.entries()) {
        if (reg === r) { aviso = { tipo: '', texto: `Enviando ${n + 1} de ${cambios.length}…` }; pintar(); }
        try {
          const res = await api(`/api/publicaciones/${c.id}`, { accion: c.campo, [c.campo]: c.despues });
          // MercadoLibre puede contestar bien y no tomar el precio (por ejemplo, con precios automáticos).
          if (c.campo === 'precio' && Number.isFinite(res.precio) && res.precio !== c.despues) {
            throw new Error(`MercadoLibre no lo tomó: quedó en ${pesos(res.precio)}.`);
          }
          const valor = (c.campo === 'precio' ? res.precio : res.cantidad) ?? c.despues;
          const f = enviadas.find(x => x.id === c.id);
          f.escrito[c.campo] = f.puesto[c.campo];   // lo enviado ya no está pendiente
          poner(f, c.campo, valor);
          f.entradas[c.campo].value = f.puesto[c.campo];
          if (res.estado) f.estado = res.estado;
          cambiados.push({ id: c.id, campo: c.campo, valor, estado: res.estado || null });
        } catch (e) {
          if (e.incierto) sinRespuesta = true;
          fallos.push(`${c.rotulo}, ${NOMBRE[c.campo]} (${String(e.message).replace(/\.$/, '')})`);
        }
      }
      const hechos = cambios.length - fallos.length;
      const texto = !fallos.length ? (hechos === 1 ? 'Cambio hecho.' : `Los ${hechos} cambios quedaron hechos.`)
        : sinRespuesta ? `${hechos ? `Se hicieron ${hechos} de ${cambios.length}. ` : ''}No se pudo confirmar: ${fallos.join('; ')}. Puede que se haya hecho igual: miralo en MercadoLibre.`
          : `${hechos ? `Se hicieron ${hechos} de ${cambios.length}. ` : 'No se hizo ningún cambio. '}Falló: ${fallos.join('; ')}.`;
      aviso = reg === r ? { tipo: fallos.length ? 'error' : 'ok', texto } : null;
      enviando = false;
      pub.ocupado = false;
      botones.forEach(b => { b.disabled = false; });
      if (cambiados.length) alCambiar(r.id, cambiados);
      repintarPanel();
      pintar();
      toast(texto);
    }

    return { reiniciar, cargar, refrescar, revisar, volver, enviar, sinGuardar };
  }

  const api = { crearPorTalle, cambiosDeFilas, lineaDeCambio };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.PorTalle = api;
})(typeof window !== 'undefined' ? window : globalThis);
