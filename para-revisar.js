/* "Para revisar": las publicaciones que piden atención, juntadas del seguimiento que la app ya trae (no pide nada nuevo
   al abrirse). Cada una abre su panel. Vive aparte de app.js para poder probar el código REAL con un DOM de mentira
   (worker/test.mjs): todo lo que toca entra por `d`. Se carga en el navegador como `ParaRevisar` y en los tests con
   require. */
(function (raiz) {
  'use strict';

  const VISITAS_SIN_VENTA = 30;   // desde acá, «la miran y no compran»; con menos todavía no dice nada

  const GRUPOS = [
    { id: 'preguntas', titulo: 'Preguntas sin responder', ayuda: 'Contestar rápido ayuda a vender.' },
    { id: 'pausadas', titulo: 'Pausadas', ayuda: 'No se ven en MercadoLibre hasta que las reactives.' },
    { id: 'sinStock', titulo: 'Sin stock', ayuda: 'Sin unidades disponibles. Las vendidas o finalizadas no aparecen.' },
    { id: 'sinVentas', titulo: 'Con visitas y sin ventas', ayuda: `Activas con ${VISITAS_SIN_VENTA} visitas o más y ninguna venta: mirá el precio, las fotos y la descripción.` }
  ];

  const plural = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;

  /** «talle 41 y 42», o cuántas variantes si no tienen talle. */
  function cualesTalles(filas, total) {
    const talles = filas.map(t => t.talle).filter(Boolean);
    if (talles.length !== filas.length) return `${filas.length} de ${total} variantes`;
    return talles.length === 1 ? `talle ${talles[0]}` : `talles ${talles.slice(0, -1).join(', ')} y ${talles[talles.length - 1]}`;
  }

  /**
   * `registros` es el historial y `seguimiento`, lo que dice MercadoLibre por registro. Lo que no se pudo saber se cuenta
   * aparte: no se toma como «está todo bien».
   */
  function armarRevision(registros, seguimiento) {
    const publicadas = registros.filter(r => r.estado === 'publicada');
    const res = { publicadas: publicadas.length, sinSeguimiento: 0, sinPreguntas: 0, sinVisitas: 0, incompletas: 0, grupos: Object.fromEntries(GRUPOS.map(g => [g.id, []])) };
    for (const r of publicadas) {
      const s = seguimiento[r.id];
      if (!s) { res.sinSeguimiento++; continue; }
      const poner = (grupo, detalle, orden = 0) => res.grupos[grupo].push({ registro: r, detalle, orden });
      const cerrada = s.estado === 'vendida' || s.estado === 'finalizada';
      const talles = s.talles || [];
      // MercadoLibre puede no contestar por algún talle: de ese no se sabe el estado, el stock ni las ventas.
      const incompleta = (r.mlItems?.length || 0) > 1 && talles.length < r.mlItems.length;
      if (incompleta) res.incompletas++;

      if (s.preguntas > 0) poner('preguntas', plural(s.preguntas, 'pregunta sin responder', 'preguntas sin responder'), s.preguntas);
      else if (s.preguntas === null) res.sinPreguntas++;
      if (cerrada) continue;

      const pausados = talles.filter(t => t.estado === 'pausada');
      if (s.estado === 'pausada') poner('pausadas', 'Pausada');
      else if (pausados.length) poner('pausadas', `Pausado: ${cualesTalles(pausados, talles.length)}`);

      const vacios = talles.filter(t => t.disponibles === 0 && t.estado !== 'finalizada');
      if (vacios.length) poner('sinStock', `Sin stock: ${cualesTalles(vacios, talles.length)}`);
      else if (!talles.length && s.disponibles === 0) poner('sinStock', 'Sin unidades disponibles');

      if (s.estado === 'activa' && !s.vendidas && !incompleta) {
        // De algunos talles puede no haber visitas: la suma es un piso, no el total.
        const parcial = talles.some(t => t.visitas === null);
        if (s.visitas >= VISITAS_SIN_VENTA) poner('sinVentas', `${parcial ? 'Al menos ' : ''}${s.visitas} visitas y ninguna venta`, s.visitas);
        else if (s.visitas == null || parcial) res.sinVisitas++;
      }
    }
    for (const lista of Object.values(res.grupos)) lista.sort((a, b) => b.orden - a.orden);   // lo más urgente arriba
    return res;
  }

  /** Lo que se dice arriba cuando no hay lista (o '' si la hay) y las salvedades de lo que no se pudo saber. */
  function mensajesDeRevision(r) {
    const hay = Object.values(r.grupos).some(l => l.length);
    if (!r.publicadas) return { estado: 'No hay publicaciones publicadas para revisar. Si recién abrís la app, tocá «Actualizar».', notas: '' };
    if (r.sinSeguimiento === r.publicadas) {
      return { estado: 'Falta el seguimiento de MercadoLibre, así que todavía no se puede saber qué revisar. Tocá «Actualizar» (necesita conexión y la cuenta conectada).', notas: '' };
    }
    const notas = [
      r.sinSeguimiento ? `${plural(r.sinSeguimiento, 'publicación quedó', 'publicaciones quedaron')} sin seguimiento: no se pudo revisar.` : '',
      r.incompletas ? `${plural(r.incompletas, 'publicación tiene', 'publicaciones tienen')} talles sin seguimiento: puede faltar algo.` : '',
      r.sinPreguntas ? 'No se pudieron consultar las preguntas.' : '',
      r.sinVisitas ? `${plural(r.sinVisitas, 'activa no tiene', 'activas no tienen')} dato de visitas.` : ''
    ].filter(Boolean).join(' ');
    return { estado: hay ? '' : notas ? 'En lo que se pudo revisar no hay nada pendiente.' : 'No hay nada para revisar: todo al día.', notas };
  }

  /** El diálogo. `d`: $, crear, registros(), seguimiento(), actualizado() (el texto «hace N min»), actualizar(), abrirPublicacion(r). */
  function crearParaRevisar(d) {
    const { $, crear } = d;
    let actualizando = false;

    const renglon = (etiqueta, clase, texto) => {
      const e = crear(etiqueta);
      if (clase) e.className = clase;
      e.textContent = texto;
      return e;
    };

    function item({ registro, detalle }) {
      const li = crear('li');
      const boton = renglon('button', 'revisar-item', '');
      boton.type = 'button';
      boton.onclick = () => d.abrirPublicacion(registro);
      const img = crear('img');
      img.alt = '';
      if (registro.thumb) img.src = registro.thumb;
      const texto = crear('span');
      texto.append(renglon('strong', '', registro.titulo), renglon('span', '', detalle));
      boton.append(img, texto);
      li.append(boton);
      return li;
    }

    /** Redibuja si está abierto: cuando llega el seguimiento o se vuelve del panel. */
    function pintar() {
      if (!$('pararevisar').open) return;
      const r = armarRevision(d.registros(), d.seguimiento());
      const m = mensajesDeRevision(r);
      $('pararevisar-grupos').replaceChildren(...GRUPOS.filter(g => r.grupos[g.id].length).map(g => {
        const seccion = crear('section');
        const ul = renglon('ul', 'revisar-lista', '');
        ul.append(...r.grupos[g.id].map(item));
        seccion.append(renglon('h3', '', `${g.titulo} (${r.grupos[g.id].length})`), renglon('p', 'ayuda', g.ayuda), ul);
        return seccion;
      }));
      $('pararevisar-estado').textContent = actualizando ? 'Preguntándole a MercadoLibre…' : m.estado;
      $('pararevisar-notas').textContent = m.notas;
      $('pararevisar-cuando').textContent = d.actualizado();
      $('pararevisar-actualizar').disabled = actualizando;
    }

    function abrir() {
      $('pararevisar').showModal();
      pintar();
    }
    function cerrar() { $('pararevisar').close(); }

    async function actualizar() {
      if (actualizando) return;
      actualizando = true;
      pintar();
      try { await d.actualizar(); } catch { /* queda lo que había, con su hora */ }
      actualizando = false;
      pintar();
    }

    return { abrir, cerrar, pintar, actualizar };
  }

  const api = { VISITAS_SIN_VENTA, armarRevision, mensajesDeRevision, crearParaRevisar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.ParaRevisar = api;
})(typeof window !== 'undefined' ? window : globalThis);
