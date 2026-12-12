/* Dónde vive el cartel de avisos. Un diálogo modal tapa (y vuelve intocable) todo lo que quede afuera, así que mientras
   haya alguno abierto el cartel va adentro del de más arriba; sin ninguno, vuelve a su lugar. Vive aparte de app.js para
   poder probar el código REAL con un DOM de mentira (worker/test.mjs). Se carga en el navegador como `CartelVY` y en los
   tests con require. */
(function (raiz) {
  'use strict';

  /** `cartel`: el elemento del aviso; `dialogos`: todos los de la página; `Observador`: MutationObserver. */
  function crearCartel({ cartel, dialogos, Observador }) {
    const casa = cartel.parentNode;
    const abiertos = dialogos.filter(d => d.open);   // en el orden en que se abrieron: el último es el que está arriba
    function ubicar() {
      const donde = abiertos[abiertos.length - 1] || casa;
      if (cartel.parentNode !== donde) donde.append(cartel);
    }
    const observador = new Observador(cambios => {
      for (const { target } of cambios) {
        const i = abiertos.indexOf(target);
        if (i >= 0) abiertos.splice(i, 1);
        if (target.open) abiertos.push(target);
      }
      ubicar();
    });
    for (const d of dialogos) observador.observe(d, { attributes: true, attributeFilter: ['open'] });
    ubicar();
  }

  const api = { crearCartel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CartelVY = api;
})(typeof window !== 'undefined' ? window : globalThis);
