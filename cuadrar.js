/* "Cuadrar todas las fotos": las que no son cuadradas pasan a 1:1, con vista previa de antes y después y confirmación.
   Nada es automático: solo se ofrece, y no cambia ninguna foto hasta confirmar. Vive aparte de app.js para poder probar
   el código REAL con un DOM de mentira (worker/test.mjs): todo lo que toca entra por `d`. Cómo queda cada foto lo arma
   `cuadrarFoto` de editor.js (lo mismo que «Completar con blanco» y «Llenar el cuadro» del editor). Se carga en el
   navegador como `CuadrarVY` y en los tests con require. */
(function (raiz) {
  'use strict';

  const MODOS = {
    blanco: 'La foto entera, centrada en un cuadrado blanco: no se corta nada.',
    recortar: 'Llena el cuadro con el centro de la foto: lo que sobra de los costados (o de arriba y abajo) se corta.'
  };

  /** `d`: $, crear, toast, fotos(), registro(), medir(url), cuadrarFoto(foto, modo), reemplazarFoto(foto, nueva), cambiaron({ portada }). */
  function crearCuadrar(d) {
    const { $, crear, toast } = d;
    const medidas = new Map();    // dataUrl → ¿cuadrada? (para no volver a medir)
    let sinCuadrar = [];          // las fotos que no son cuadradas
    let vueltaRevisar = 0;
    let modo = 'blanco';
    let vuelta = 0;               // cada vista previa: una que llega tarde se descarta
    let preparadas = [];          // [{ foto, antes, despues }]
    let lote = null;              // lo último que se cuadró, para deshacerlo: { registro, cambios: [{ foto, previo, despues }] }

    async function esCuadrada(url) {
      if (!medidas.has(url)) {
        const { ancho, alto } = await d.medir(url);
        medidas.set(url, ancho === alto);
      }
      return medidas.get(url);
    }

    /** Lo que se cuadró y sigue igual que como quedó (lo que se editó después ya no se deshace). */
    function deshacibles() {
      if (!lote || lote.registro !== d.registro()) return [];
      const fotos = d.fotos();
      return lote.cambios.filter(c => fotos.includes(c.foto) && c.foto.dataUrl === c.despues);
    }

    /** Muestra u oculta los dos botones según las fotos que hay ahora. Se llama cada vez que se redibujan. */
    async function revisar() {
      const mia = ++vueltaRevisar;
      $('cuadrar-deshacer').hidden = !deshacibles().length;
      const fotos = [...d.fotos()];
      const cuadradas = await Promise.all(fotos.map(f => esCuadrada(f.dataUrl).catch(() => true)));
      if (mia !== vueltaRevisar) return;
      sinCuadrar = fotos.filter((_, i) => !cuadradas[i]);
      const n = sinCuadrar.length;
      $('cuadrar-abrir').hidden = !n;
      $('cuadrar-abrir').textContent = `▣ Cuadrar todas las fotos (${n} ${n === 1 ? 'no es cuadrada' : 'no son cuadradas'})`;
    }

    const figura = (url, texto) => {
      const f = crear('figure');
      const img = crear('img');
      img.src = url;
      img.alt = texto;
      const pie = crear('figcaption');
      pie.textContent = texto;
      f.append(img, pie);
      return f;
    };

    function marcarModo() {
      for (const m of Object.keys(MODOS)) {
        const si = m === modo;
        $(`cuadrar-${m}`).className = si ? 'filtro activo' : 'filtro';
        $(`cuadrar-${m}`).setAttribute('aria-pressed', String(si));
      }
      $('cuadrar-ayuda').textContent = MODOS[modo];
    }

    /** Arma la vista previa. Hasta que esté entera no se puede confirmar. */
    async function preparar() {
      const mia = ++vuelta;
      preparadas = [];
      marcarModo();
      $('cuadrar-lista').replaceChildren();
      $('cuadrar-si').disabled = true;
      $('cuadrar-si').textContent = 'Cuadrar';
      $('cuadrar-estado').textContent = 'Armando la vista previa…';
      const listas = [];
      let malas = 0;
      for (const foto of sinCuadrar) {
        const antes = foto.dataUrl;
        try {
          const despues = await d.cuadrarFoto(foto, modo);
          listas.push({ foto, antes, despues });
        } catch { malas++; }
        if (mia !== vuelta) return;
      }
      preparadas = listas;
      $('cuadrar-lista').replaceChildren(...listas.map(p => {
        const li = crear('li');
        const n = d.fotos().indexOf(p.foto) + 1;
        li.append(figura(p.antes, `Foto ${n}: antes`), figura(p.despues.dataUrl, 'Después'));
        return li;
      }));
      $('cuadrar-estado').textContent = malas ? `${malas === 1 ? 'Una foto no se pudo leer' : `${malas} fotos no se pudieron leer`}: queda como está.` : '';
      $('cuadrar-si').disabled = !listas.length;
      $('cuadrar-si').textContent = listas.length === 1 ? 'Cuadrar 1 foto' : `Cuadrar ${listas.length} fotos`;
    }

    function abrir() {
      if (!sinCuadrar.length) return;
      modo = 'blanco';
      $('cuadrar').showModal();
      return preparar();
    }

    function elegir(cual) {
      if (!MODOS[cual] || cual === modo) return;
      modo = cual;
      return preparar();
    }

    function cerrar() { $('cuadrar').close(); }

    function confirmar() {
      if ($('cuadrar-si').disabled || !$('cuadrar').open) return;
      const fotos = d.fotos();
      const cambios = [];
      for (const { foto, antes, despues } of preparadas) {
        if (!fotos.includes(foto) || foto.dataUrl !== antes) continue;   // cambió desde que se mostró: no se toca
        const previo = { ...foto };
        d.reemplazarFoto(foto, despues);
        cambios.push({ foto, previo, despues: foto.dataUrl });
      }
      preparadas = [];
      $('cuadrar-si').disabled = true;
      cerrar();
      if (!cambios.length) return;
      lote = { registro: d.registro(), cambios };
      d.cambiaron({ portada: cambios.some(c => c.foto === fotos[0]) });
      $('cuadrar-deshacer').hidden = false;
      toast(cambios.length === 1 ? 'Quedó cuadrada.' : `Quedaron cuadradas ${cambios.length} fotos.`, { accion: 'Deshacer', alAccion: deshacer, ms: 10000 });
    }

    /** Vuelve cada foto a como estaba antes de cuadrar. Las que se cambiaron después quedan como están. */
    function deshacer() {
      const vuelven = deshacibles();
      if (!vuelven.length) return;
      const fotos = d.fotos();
      const quedan = lote.cambios.length - vuelven.length;
      for (const { foto, previo } of vuelven) {
        for (const clave of Object.keys(foto)) delete foto[clave];
        Object.assign(foto, previo);
      }
      lote = null;
      $('cuadrar-deshacer').hidden = true;
      d.cambiaron({ portada: vuelven.some(c => c.foto === fotos[0]) });
      toast(quedan ? 'Deshecho. Las que cambiaste o sacaste después quedan como están.' : 'Listo: las fotos quedaron como antes.');
    }

    return { revisar, abrir, elegir, confirmar, cerrar, deshacer };
  }

  const api = { crearCuadrar };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CuadrarVY = api;
})(typeof window !== 'undefined' ? window : globalThis);
