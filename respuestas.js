/* "Respuestas guardadas": frases propias para contestar preguntas y mensajes de post-venta. Vive aparte de app.js para
   poder probar el código REAL con un DOM de mentira (worker/test.mjs): todo lo que toca entra por `d`. Se carga en el
   navegador como `RespuestasVY` y en los tests con require.

   Quedan en el dispositivo (y en el respaldo). Solo se guarda lo que la persona escribe en este diálogo y manda con
   «Guardar»: nunca se toma nada de una pregunta, de una venta ni del cuadro de respuesta. Tocar una frase la pone en el
   cuadro; no envía nada. */
(function (raiz) {
  'use strict';

  const MAX_FRASES = 30;
  const MAX_FRASE = 2000;   // lo más largo que acepta una respuesta a una pregunta; en post-venta entran 350
  const MAX_POSVENTA = 350;

  const limpiarFrase = t => (typeof t === 'string' ? t.replace(/\r\n?/g, '\n').trim() : '');

  /** Las que sirven: sin vacías, repetidas ni demasiado largas, y hasta el tope. */
  function sanear(lista) {
    if (!Array.isArray(lista)) return [];
    return [...new Set(lista.map(limpiarFrase).filter(t => t && t.length <= MAX_FRASE))].slice(0, MAX_FRASES);
  }

  /** Cómo queda el cuadro: lo escrito tal cual y la frase debajo. Si no entra en `max`, no se toca (no se recorta). */
  function insertar(escrito, frase, max) {
    const antes = String(escrito ?? '');
    const junto = antes.trim() ? `${antes.replace(/\s+$/, '')}\n${frase}` : frase;
    if (max && junto.length > max) return { ok: false, texto: antes, sobran: junto.length - max };
    return { ok: true, texto: junto };
  }

  /** `d`: $, crear(etiqueta) y almacen { leer(), escribir(texto) }. */
  function crearRespuestas(d) {
    const { $, crear, almacen } = d;
    const barras = new Set();   // las que están en pantalla: se redibujan cuando cambia la lista
    let editando = null;        // la frase que se está editando (null = una nueva)
    let borrada = null;         // { texto, lugar }: la última borrada, para «Deshacer»

    function textos() {
      try { return sanear(JSON.parse(almacen.leer() || '[]')); } catch { return []; }
    }
    function escribirLista(lista) {
      try { almacen.escribir(JSON.stringify(lista)); return true; } catch { return false; }
    }

    const renglon = (etiqueta, clase, texto) => {
      const e = crear(etiqueta);
      if (clase) e.className = clase;
      e.textContent = texto;
      return e;
    };
    const boton = (clase, texto, alTocar) => {
      const b = renglon('button', clase, texto);
      b.type = 'button';
      b.onclick = alTocar;
      return b;
    };

    /* ---- los botones debajo de cada cuadro ---- */

    function pintarBarra(barra) {
      const { chips, aviso, campo, max, alInsertar, caja } = barra;
      const lista = textos();
      aviso.textContent = lista.length ? '' : 'Todavía no guardaste ninguna.';
      chips.replaceChildren(...lista.map(frase => {
        const b = boton('filtro frase', frase, () => {
          if (campo.disabled) return;
          const r = insertar(campo.value, frase, max);
          if (!r.ok) {
            aviso.textContent = `No entra: en este cuadro van hasta ${max} caracteres y sobrarían ${r.sobran}.`;
            return;
          }
          aviso.textContent = '';
          campo.value = r.texto;
          caja.open = false;
          campo.focus?.();
          alInsertar?.();
        });
        b.title = frase;
        return b;
      }));
    }

    /** El desplegable «Respuestas guardadas» para un cuadro de texto; `max` es el largo que admite ese cuadro. */
    function barra(campo, { max = MAX_FRASE, alInsertar } = {}) {
      const caja = renglon('details', 'frases', '');
      const chips = renglon('div', 'frases-chips', '');
      const aviso = renglon('p', 'ayuda', '');
      aviso.setAttribute?.('role', 'status');
      const b = { caja, chips, aviso, campo, max, alInsertar };
      caja.append(renglon('summary', '', 'Respuestas guardadas'), chips, aviso, boton('enlace', 'Crear o editar mis respuestas', abrir));
      barras.add(b);
      pintarBarra(b);
      // La lista pudo cambiar mientras estaba cerrado.
      caja.ontoggle = () => { if (caja.open) pintarBarra(b); };
      return caja;
    }

    /** Al cambiar la lista. Las que ya salieron de la página se descartan acá (recién creadas todavía no están en ella). */
    function pintarBarras() {
      for (const b of barras) {
        if (b.caja.isConnected === false) barras.delete(b);
        else pintarBarra(b);
      }
    }

    /* ---- el diálogo para crear, editar y borrar ---- */

    const escrito = () => limpiarFrase($('frases-texto').value);
    /** Hay algo en el cuadro que todavía no está guardado. */
    const sinGuardar = () => !!escrito() && escrito() !== (editando ?? '');

    function error(texto) {
      $('frases-error').textContent = texto || '';
      $('frases-error').hidden = !texto;
    }

    function contar() {
      const n = escrito().length;
      $('frases-contador').textContent = `${n} / ${MAX_FRASE}${n > MAX_POSVENTA ? ` · en un mensaje de post-venta no entra (hasta ${MAX_POSVENTA})` : ''}`;
    }

    function pintar() {
      const lista = textos();
      $('frases-lista').replaceChildren(...lista.map(frase => {
        const li = crear('li');
        const acciones = renglon('div', 'frases-acciones', '');
        acciones.append(boton('enlace', 'Editar', () => editar(frase)), boton('enlace peligro-chico', 'Borrar', () => borrar(frase)));
        li.append(renglon('p', '', frase), acciones);
        return li;
      }));
      $('frases-vacio').hidden = lista.length > 0;
      $('frases-rotulo').textContent = editando === null ? 'Nueva respuesta' : 'Editando una respuesta';
      $('frases-guardar').textContent = editando === null ? 'Guardar respuesta' : 'Guardar cambios';
      $('frases-cancelar').hidden = editando === null;
      $('frases-deshacer').hidden = !borrada;
      contar();
      pintarBarras();
    }

    function abrir() {
      borrada = null;
      error('');
      pintar();   // lo que había quedado escrito en el cuadro sigue ahí
      $('frases').showModal();
    }
    function cerrar() { $('frases').close(); }

    function escribir() {
      error('');
      contar();
    }

    function guardar() {
      const t = escrito();
      const lista = textos();
      const lugar = editando === null ? -1 : lista.indexOf(editando);
      const problema = !t ? 'Escribí la respuesta.'
        : t.length > MAX_FRASE ? `Es muy larga: hasta ${MAX_FRASE} caracteres.`
          : lista.some((x, i) => x === t && i !== lugar) ? 'Ya tenés esa respuesta guardada.'
            : lugar < 0 && lista.length >= MAX_FRASES ? `Entran hasta ${MAX_FRASES} respuestas: borrá alguna.` : '';
      if (problema) { error(problema); return; }
      if (lugar < 0) lista.push(t);
      else lista[lugar] = t;
      if (!escribirLista(lista)) { error('No se pudo guardar en este dispositivo. Lo escrito sigue en el cuadro.'); return; }
      editando = null;
      borrada = null;
      $('frases-texto').value = '';
      error('');
      pintar();
    }

    function editar(frase) {
      if (frase === editando) return;
      if (sinGuardar()) { error('Primero guardá (o borrá) lo que estás escribiendo.'); return; }
      editando = frase;
      $('frases-texto').value = frase;
      error('');
      pintar();
    }

    function cancelar() {
      editando = null;
      $('frases-texto').value = '';
      error('');
      pintar();
    }

    /** Borrado chico: desaparece ya y se puede deshacer. */
    function borrar(frase) {
      const lista = textos();
      const lugar = lista.indexOf(frase);
      if (lugar < 0) return;
      lista.splice(lugar, 1);
      if (!escribirLista(lista)) { error('No se pudo borrar en este dispositivo.'); return; }
      borrada = { texto: frase, lugar };
      if (editando === frase) editando = null;   // lo que está en el cuadro queda, como una nueva
      error('');
      pintar();
    }

    function deshacer() {
      if (!borrada) return;
      const lista = textos();
      if (!lista.includes(borrada.texto)) lista.splice(borrada.lugar, 0, borrada.texto);
      if (!escribirLista(sanear(lista))) { error('No se pudo recuperar en este dispositivo.'); return; }
      borrada = null;
      pintar();
    }

    /** Suma las de un respaldo, sin tocar las que ya están. Devuelve cuántas entraron. */
    function sumar(nuevas) {
      const antes = textos();
      const despues = sanear([...antes, ...sanear(nuevas)]);
      if (despues.length === antes.length || !escribirLista(despues)) return 0;
      pintarBarras();
      return despues.length - antes.length;
    }

    return { textos, sumar, barra, abrir, cerrar, escribir, guardar, editar, cancelar, borrar, deshacer };
  }

  const api = { MAX_FRASES, MAX_FRASE, sanear, insertar, crearRespuestas };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.RespuestasVY = api;
})(typeof window !== 'undefined' ? window : globalThis);
