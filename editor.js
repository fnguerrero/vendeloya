/* ============================================================
   editor.js — el editor de fotos de VendeloYa.

   Recortar (con proporciones), dejarla cuadrada (recortando o
   completando con blanco), girar, ajustar brillo / contraste /
   saturación / nitidez y mover la foto (portada, orden, sacar).
   Todo es manual: nada se mejora solo, y la foto original queda
   guardada para poder volver a ella.

   Usa lo de app.js (estado, MAX_FOTOS, LADO_FOTO, LADO_MINIMO,
   hacerPortada, moverFoto, fotosCambiaron, toast, $). app.js usa
   girarZona (al rotar una foto desde la miniatura).
   ============================================================ */

const AJUSTES_CERO = { brillo: 0, contraste: 0, saturacion: 0, nitidez: 0 };
const LADO_VISTA = 900;       // la vista previa se trabaja más chica, para que los controles respondan rápido
const MIN_RECORTE = 28;       // lado mínimo del recorte en la vista (px)

const editor = {
  idx: -1,
  destino: null,        // otra lista de fotos que no es la de la publicación nueva: { fotos(), cambiaron(), aspecto }
  trabajo: null,        // canvas con la foto (ya girada), en tamaño real
  vista: null,          // canvas chico para mostrar
  base: null,           // píxeles de la vista sin ajustes
  escala: 1,            // trabajo → vista
  recorte: { x: 0, y: 0, w: 1, h: 1 },   // en fracciones de la foto
  aspecto: null,        // ancho / alto, o null si es libre
  ajustes: { ...AJUSTES_CERO },
  girado: false,        // se giró la foto en esta edición
  completar: false,     // se completa con blanco hasta quedar cuadrada
  zona: null,           // en una ya completada: dónde está la foto (fracciones); afuera es margen blanco
  pendiente: 0
};

/* De qué lista son las fotos que se editan y a quién se le avisa cuando cambian. */
const fotosDelEditor = () => (editor.destino ? editor.destino.fotos() : estado.fotos);
const cambioEnFotos = opciones => (editor.destino ? editor.destino.cambiaron(opciones) : fotosCambiaron(opciones));

/* ---------- lienzos ---------- */

const nuevoLienzo = (w, h) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

function cargarImagen(url) {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => mal(new Error('No se pudo abrir la foto.'));
    img.src = url;
  });
}

/* ---------- ajustes de color (manuales) ---------- */

const hayAjustes = a => !!(a.brillo || a.contraste || a.saturacion || a.nitidez || a.blanco?.some(f => Math.abs(f - 1) > 0.005));

/** Aplica brillo, contraste, saturación y nitidez sobre los píxeles (ImageData). */
function aplicarAjustes(datos, a) {
  const d = datos.data;
  const suma = a.brillo * 2.55;
  const c = a.contraste * 2.55;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  const sat = 1 + a.saturacion / 100;
  const wb = a.blanco || null;   // balance de blancos: un factor por canal (solo lo pone Mejorar)
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (wb) { r *= wb[0]; g *= wb[1]; b *= wb[2]; }
    r = factor * (r + suma - 128) + 128;
    g = factor * (g + suma - 128) + 128;
    b = factor * (b + suma - 128) + 128;
    const gris = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = Math.max(0, Math.min(255, gris + (r - gris) * sat));
    d[i + 1] = Math.max(0, Math.min(255, gris + (g - gris) * sat));
    d[i + 2] = Math.max(0, Math.min(255, gris + (b - gris) * sat));
  }
  if (a.nitidez > 0) afilar(datos, (a.nitidez / 100) * 1.4);
  return datos;
}

/** Máscara de nitidez: original + cantidad × (original − desenfoque 3×3). */
function afilar(datos, cantidad) {
  const { width: w, height: h, data: d } = datos;
  const copia = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += copia[((y + dy) * w + x + dx) * 4 + k];
        d[i + k] = copia[i + k] + cantidad * (copia[i + k] - s / 9);
      }
    }
  }
}

/* ---------- vista previa ---------- */

function armarVista() {
  const t = editor.trabajo;
  const caja = $('editor-escena');
  const maxW = Math.max(200, caja.clientWidth - 8);
  const maxH = Math.max(200, Math.min(innerHeight * 0.52, 620));
  // Completando con blanco, lo que se ve es el cuadrado entero.
  const lado = Math.max(t.width, t.height);
  const [ancho, alto] = editor.completar ? [lado, lado] : [t.width, t.height];
  editor.escala = Math.min(1, LADO_VISTA / lado, maxW / ancho, maxH / alto);
  editor.vista = nuevoLienzo(t.width * editor.escala, t.height * editor.escala);
  const v = editor.vista.getContext('2d', { willReadFrequently: true });
  v.drawImage(t, 0, 0, editor.vista.width, editor.vista.height);
  editor.base = v.getImageData(0, 0, editor.vista.width, editor.vista.height);
  const lienzo = $('editor-lienzo');
  lienzo.width = Math.max(1, Math.round(ancho * editor.escala));
  lienzo.height = Math.max(1, Math.round(alto * editor.escala));
  lienzo.style.width = `${lienzo.width}px`;
  lienzo.style.height = `${lienzo.height}px`;
  $('editor-blanco').disabled = t.width === t.height;   // ya cuadrada: no hay nada que completar
  pintarVista();
  pintarRecorte();
}

/** Pone los píxeles de la foto en el lienzo; completando con blanco, centrados sobre blanco. */
function ponerEnLienzo(datos) {
  const lienzo = $('editor-lienzo');
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.putImageData(datos, Math.round((lienzo.width - datos.width) / 2), Math.round((lienzo.height - datos.height) / 2));
}

function pintarVista() {
  const copia = new ImageData(new Uint8ClampedArray(editor.base.data), editor.base.width, editor.base.height);
  const con = hayAjustes(editor.ajustes);
  ponerEnLienzo(con ? blanquearMargen(aplicarAjustes(copia, editor.ajustes), editor.zona) : copia);
  $('editor-ver-antes').hidden = !con;   // "Antes" solo tiene sentido con algo aplicado
}

/* ---------- mejorar con un toque ---------- */

/** Ajustes calculados de la foto: niveles (brillo y contraste), balance de blancos sobre
 *  lo más claro, un poco de saturación si está lavada y nitidez suave. Nada generativo:
 *  son los mismos controles de siempre, con valores sacados del histograma. */
function calcularMejora(datos) {
  const d = datos.data;
  const hist = new Uint32Array(256);
  let n = 0, sr = 0, sg = 0, sb = 0, claros = 0, satSuma = 0;
  for (let i = 0; i < d.length; i += 16) {   // 1 de cada 4 píxeles alcanza
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const l = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    hist[l]++;
    n++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSuma += mx ? (mx - mn) / mx : 0;
    if (l > 170) { sr += r; sg += g; sb += b; claros++; }
  }
  if (!n) return { ...AJUSTES_CERO };
  const percentil = p => { let acum = 0; for (let v = 0; v < 256; v++) { acum += hist[v]; if (acum >= n * p) return v; } return 255; };
  const p2 = percentil(0.02), p98 = percentil(0.98);
  const rango = Math.max(1, p98 - p2);
  const brillo = Math.max(-30, Math.min(30, Math.round(((128 - (p2 + p98) / 2) / 2.55) * 0.5)));
  const contraste = Math.max(0, Math.min(35, Math.round(((235 - rango) / 2.55) * 0.5)));
  const saturacion = satSuma / n < 0.22 ? 12 : 0;
  let blanco = [1, 1, 1];
  if (claros > n * 0.02) {
    const mr = sr / claros, mg = sg / claros, mb = sb / claros, gris = (mr + mg + mb) / 3;
    const f = m => Math.max(0.85, Math.min(1.15, gris / m));
    blanco = [f(mr), f(mg), f(mb)];
  }
  return { brillo, contraste, saturacion, nitidez: 20, blanco };
}

function pedirVista() {
  if (editor.pendiente) return;
  editor.pendiente = requestAnimationFrame(() => { editor.pendiente = 0; pintarVista(); });
}

/* ---------- recorte ---------- */

const vistaAncho = () => $('editor-lienzo').width;
const vistaAlto = () => $('editor-lienzo').height;

function pintarRecorte() {
  const r = editor.recorte;
  const el = $('editor-recorte');
  const W = vistaAncho(), H = vistaAlto();
  el.hidden = editor.completar;   // completando con blanco no se corta nada
  Object.assign(el.style, { left: `${r.x * W}px`, top: `${r.y * H}px`, width: `${r.w * W}px`, height: `${r.h * H}px` });
  // Cómo queda, en píxeles reales, para saber si la foto queda chica.
  const t = editor.trabajo, lado = Math.max(t.width, t.height), p = recorteEnPixeles();
  const px = editor.completar ? [lado, lado] : [p.w, p.h];
  $('editor-medidas').textContent = `${px[0]} × ${px[1]} px`;
  $('editor-medidas').classList.toggle('chica', Math.max(...px) < LADO_MINIMO);
}

function recorteCompleto() {
  editor.recorte = { x: 0, y: 0, w: 1, h: 1 };
}

/** El recorte en píxeles de la foto. Con 1:1 los dos lados salen iguales: las fracciones vienen
 *  de la vista, que tiene los lados redondeados, y al pasarlas pueden diferir en 1 o 2 px. */
function recorteEnPixeles(ed = editor) {
  const t = ed.trabajo, r = ed.recorte;
  let w = Math.max(1, Math.round(r.w * t.width)), h = Math.max(1, Math.round(r.h * t.height));
  if (ed.aspecto === 1) w = h = Math.min(w, h);
  return { x: Math.round(r.x * t.width), y: Math.round(r.y * t.height), w, h };
}

/** El rectángulo más grande con esa proporción, centrado en una foto de W × H (en fracciones). */
function recorteCentrado(W, H, aspecto) {
  let w = W, h = W / aspecto;
  if (h > H) { h = H; w = H * aspecto; }
  return { x: (W - w) / 2 / W, y: (H - h) / 2 / H, w: w / W, h: h / H };
}

function recorteConAspecto(aspecto) {
  editor.recorte = recorteCentrado(editor.trabajo.width, editor.trabajo.height, aspecto);
}

function elegirAspecto(valor) {
  editor.aspecto = valor ? Number(valor) : null;
  for (const b of document.querySelectorAll('#editor [data-aspecto]')) b.classList.toggle('activo', b.dataset.aspecto === (valor || ''));
  if (editor.aspecto) recorteConAspecto(editor.aspecto);
  pintarRecorte();
}

/** Arrastrar el recorte entero o una de sus esquinas (mouse y dedo, con Pointer Events). */
function iniciarArrastre(e) {
  const asa = e.target.closest('[data-asa]')?.dataset.asa;
  const W = vistaAncho(), H = vistaAlto();
  const r0 = editor.recorte;
  const caja = { x: r0.x * W, y: r0.y * H, w: r0.w * W, h: r0.h * H };
  const inicio = { x: e.clientX, y: e.clientY };
  const escena = $('editor-lienzo').getBoundingClientRect();
  e.preventDefault();
  try { $('editor-recorte').setPointerCapture(e.pointerId); } catch { /* sin captura, el arrastre sigue por el elemento */ }

  const mover = ev => {
    const dx = ev.clientX - inicio.x, dy = ev.clientY - inicio.y;
    let x = caja.x, y = caja.y, w = caja.w, h = caja.h;
    if (!asa) {
      x = Math.max(0, Math.min(W - w, caja.x + dx));
      y = Math.max(0, Math.min(H - h, caja.y + dy));
    } else {
      // La esquina opuesta queda fija; el puntero decide la nueva.
      const fijoX = asa.includes('w') ? caja.x + caja.w : caja.x;
      const fijoY = asa.includes('n') ? caja.y + caja.h : caja.y;
      const px = Math.max(0, Math.min(W, ev.clientX - escena.left));
      const py = Math.max(0, Math.min(H, ev.clientY - escena.top));
      const sentidoX = px >= fijoX ? 1 : -1, sentidoY = py >= fijoY ? 1 : -1;
      const espacioX = sentidoX > 0 ? W - fijoX : fijoX;
      const espacioY = sentidoY > 0 ? H - fijoY : fijoY;
      w = Math.max(MIN_RECORTE, Math.min(Math.abs(px - fijoX), espacioX));
      h = Math.max(MIN_RECORTE, Math.min(Math.abs(py - fijoY), espacioY));
      if (editor.aspecto) {
        w = Math.min(w, h * editor.aspecto, espacioY * editor.aspecto);
        w = Math.max(w, MIN_RECORTE);
        h = w / editor.aspecto;
      }
      x = sentidoX > 0 ? fijoX : fijoX - w;
      y = sentidoY > 0 ? fijoY : fijoY - h;
    }
    editor.recorte = { x: x / W, y: y / H, w: w / W, h: h / H };
    pintarRecorte();
  };
  const soltar = () => {
    $('editor-recorte').removeEventListener('pointermove', mover);
    $('editor-recorte').removeEventListener('pointerup', soltar);
    $('editor-recorte').removeEventListener('pointercancel', soltar);
  };
  $('editor-recorte').addEventListener('pointermove', mover);
  $('editor-recorte').addEventListener('pointerup', soltar);
  $('editor-recorte').addEventListener('pointercancel', soltar);
}
$('editor-recorte').addEventListener('pointerdown', iniciarArrastre);

/* ---------- completar con blanco ---------- */

function marcarCompletar(si) {
  editor.completar = si;
  $('editor-blanco').classList.toggle('activo', si);
  $('editor-blanco').setAttribute('aria-pressed', String(si));
}

/** La foto entera en un cuadrado blanco (o dejar de hacerlo). Se guarda recién con Aplicar. */
function completarConBlanco(si) {
  if (editor.completar === si) return;
  marcarCompletar(si);
  if (si) { recorteCompleto(); elegirAspecto(''); }
  armarVista();
}

/** El lienzo centrado en un cuadrado blanco de su lado mayor: no corta ni agranda la foto. */
function enCuadradoBlanco(foto) {
  const lado = Math.max(foto.width, foto.height);
  const cuadro = nuevoLienzo(lado, lado);
  const c = cuadro.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, lado, lado);
  c.drawImage(foto, Math.round((lado - foto.width) / 2), Math.round((lado - foto.height) / 2));
  return cuadro;
}

/* ---------- margen blanco ya guardado ---------- */
/* Una foto completada con blanco se acuerda de dónde está la foto de verdad (`zona`, en
   fracciones), para que los ajustes de una edición posterior tampoco pinten el margen. */

/** La parte de la zona que queda dentro del corte, en fracciones del corte. */
function zonaEnCorte(zona, corte) {
  const x = Math.max(zona.x, corte.x), y = Math.max(zona.y, corte.y);
  const w = Math.max(0, Math.min(zona.x + zona.w, corte.x + corte.w) - x);
  const h = Math.max(0, Math.min(zona.y + zona.h, corte.y + corte.h) - y);
  return { x: (x - corte.x) / corte.w, y: (y - corte.y) / corte.h, w: w / corte.w, h: h / corte.h };
}

/** La zona de una foto de w × h después de centrarla en el cuadrado blanco. */
function zonaEnCuadrado(zona, w, h) {
  const lado = Math.max(w, h);
  return {
    x: (Math.round((lado - w) / 2) + zona.x * w) / lado, y: (Math.round((lado - h) / 2) + zona.y * h) / lado,
    w: zona.w * w / lado, h: zona.h * h / lado
  };
}

/** La zona después de girar la foto 90° (sentido > 0: a la derecha). */
function girarZona(z, sentido) {
  if (!z) return null;
  return sentido > 0 ? { x: 1 - z.y - z.h, y: z.x, w: z.h, h: z.w } : { x: z.y, y: 1 - z.x - z.w, w: z.h, h: z.w };
}

/** Deja blanco lo que está fuera de la zona. */
function blanquearMargen(datos, zona) {
  if (!zona) return datos;
  const { width: W, height: H, data: d } = datos;
  const x0 = Math.round(zona.x * W), x1 = Math.round((zona.x + zona.w) * W);
  const y0 = Math.round(zona.y * H), y1 = Math.round((zona.y + zona.h) * H);
  for (let y = 0; y < H; y++) {
    const ini = y * W * 4, fin = ini + W * 4;
    if (y < y0 || y >= y1) d.fill(255, ini, fin);
    else { d.fill(255, ini, ini + x0 * 4); d.fill(255, ini + x1 * 4, fin); }
  }
  return datos;
}

/* ---------- girar y restablecer ---------- */

function girarTrabajo(sentido) {
  const t = editor.trabajo;
  const g = nuevoLienzo(t.height, t.width);
  const c = g.getContext('2d');
  if (sentido > 0) { c.translate(g.width, 0); c.rotate(Math.PI / 2); } else { c.translate(0, g.height); c.rotate(-Math.PI / 2); }
  c.drawImage(t, 0, 0);
  editor.trabajo = g;
  editor.zona = girarZona(editor.zona, sentido);
  recorteCompleto();
  editor.aspecto = null;
  elegirAspecto('');
  armarVista();
}

/** La foto en un lienzo, a tamaño real. */
async function lienzoDeFoto(url) {
  const img = await cargarImagen(url);
  const t = nuevoLienzo(img.naturalWidth, img.naturalHeight);
  t.getContext('2d').drawImage(img, 0, 0);
  return t;
}

async function cargarTrabajo(url) {
  editor.trabajo = await lienzoDeFoto(url);
}

function pintarAjustes() {
  for (const clave of Object.keys(AJUSTES_CERO)) {
    const valor = editor.ajustes[clave] || 0;
    $(`aj-${clave}`).value = valor;
    $(`aj-${clave}`).nextElementSibling.textContent = valor;
  }
}

async function restablecer() {
  const f = fotosDelEditor()[editor.idx];
  editor.ajustes = { ...AJUSTES_CERO };
  marcarCompletar(false);
  pintarAjustes();
  await cargarTrabajo(f.dataUrl);
  editor.zona = f.zona || null;
  recorteCompleto();
  elegirAspecto('');
  armarVista();
}

/* ---------- abrir y aplicar ---------- */

async function abrirEditor(i, destino = null) {
  editor.destino = destino;
  const f = fotosDelEditor()[i];
  if (!f) return;
  editor.idx = i;
  editor.girado = false;
  $('editor').showModal();
  try {
    await restablecer();
    if (destino?.aspecto) elegirAspecto(destino.aspecto);
  } catch (e) {
    $('editor').close();
    toast(e.message);
    return;
  }
  pintarOrden();
}

/** Lo que dicen los botones de orden y de "volver a la original". */
function pintarOrden() {
  const i = editor.idx, fotos = fotosDelEditor(), n = fotos.length;
  const conservarUna = !!editor.destino || !$('paso-revision').hidden;
  $('editor-titulo').textContent = `Foto ${i + 1} de ${n}${i === 0 ? ' · portada' : ''}`;
  $('editor-antes').disabled = i === 0;
  $('editor-despues').disabled = i === n - 1;
  $('editor-portada').disabled = i === 0;
  $('editor-sacar').disabled = conservarUna && n <= 1;
  $('editor-original').hidden = !fotos[i]?.original;
}

/** La foto editada y, si le queda margen blanco, dónde está la foto adentro. `ed` es lo que se le hace: el editor abierto o
 *  lo que arma «Cuadrar todas las fotos» (trabajo, recorte, aspecto, ajustes, completar y zona). */
function exportar(ed = editor) {
  const t = ed.trabajo;
  const { x: sx, y: sy, w: sw, h: sh } = recorteEnPixeles(ed);
  let zona = ed.zona && zonaEnCorte(ed.zona, { x: sx / t.width, y: sy / t.height, w: sw / t.width, h: sh / t.height });
  const esc = Math.min(1, LADO_FOTO / Math.max(sw, sh));
  const salida = nuevoLienzo(sw * esc, sh * esc);
  const c = salida.getContext('2d', { willReadFrequently: true });
  c.drawImage(t, sx, sy, sw, sh, 0, 0, salida.width, salida.height);
  if (hayAjustes(ed.ajustes)) c.putImageData(blanquearMargen(aplicarAjustes(c.getImageData(0, 0, salida.width, salida.height), ed.ajustes), zona), 0, 0);
  // El blanco se suma después de los ajustes: el margen queda blanco aunque se baje el brillo.
  if (ed.completar) zona = zonaEnCuadrado(zona || { x: 0, y: 0, w: 1, h: 1 }, salida.width, salida.height);
  const dataUrl = (ed.completar ? enCuadradoBlanco(salida) : salida).toDataURL('image/jpeg', 0.9);
  // Si la zona ocupa toda la foto, ya no hay margen que cuidar.
  return { dataUrl, zona: zona && (zona.w < 0.999999 || zona.h < 0.999999) ? zona : null };
}

/** ¿Hay algo para aplicar? (recorte, blanco, ajustes o giro respecto de lo que está en la foto). */
function huboCambios() {
  const t = editor.trabajo, p = recorteEnPixeles();   // en píxeles: sacar 1 px también es un cambio
  return !!(hayAjustes(editor.ajustes) || editor.girado || editor.completar || p.x > 0 || p.y > 0 || p.w < t.width || p.h < t.height);
}

function aplicarEdicion() {
  const f = fotosDelEditor()[editor.idx];
  if (!f || !editor.trabajo || !huboCambios()) { $('editor').close(); return; }
  reemplazarFoto(f, exportar());
  editor.girado = false;
  $('editor').close();
  cambioEnFotos({ portada: editor.idx === 0 });
  toast('Foto editada. Podés volver a la original cuando quieras.');
}

/** Pone en la foto lo que se le hizo, guardando la original para poder volver. */
function reemplazarFoto(f, { dataUrl, zona }) {
  if (!f.original) {                       // la primera vez se guarda la original (con su margen, si ya lo traía)
    f.original = f.dataUrl;
    if (f.zona) f.zonaOriginal = f.zona;
  }
  f.dataUrl = dataUrl;
  if (zona) f.zona = zona; else delete f.zona;
  delete f.id;                            // cambió: MercadoLibre la tiene que volver a subir
}

/* ---------- dejar cuadrada una foto sin abrir el editor (lo usa «Cuadrar todas las fotos») ---------- */

/** La foto cuadrada: `recortar` es «Llenar el cuadro» (el centro, 1:1) y cualquier otro modo, «Completar con blanco».
 *  No cambia la foto: devuelve cómo quedaría, para mostrarlo antes. */
async function cuadrarFoto(foto, modo) {
  const trabajo = await lienzoDeFoto(foto.dataUrl);
  const recortar = modo === 'recortar';
  return exportar({
    trabajo, aspecto: recortar ? 1 : null, completar: !recortar, ajustes: AJUSTES_CERO, zona: foto.zona || null,
    recorte: recortar ? recorteCentrado(trabajo.width, trabajo.height, 1) : { x: 0, y: 0, w: 1, h: 1 }
  });
}

/* ---------- eventos ---------- */

$('editor-cancelar').addEventListener('click', () => $('editor').close());
$('editor-aplicar').addEventListener('click', aplicarEdicion);
$('editor-izq').addEventListener('click', () => { editor.girado = true; girarTrabajo(-1); });
$('editor-der').addEventListener('click', () => { editor.girado = true; girarTrabajo(1); });
$('editor-restablecer').addEventListener('click', () => { editor.girado = false; restablecer(); });
$('editor-mejorar').addEventListener('click', () => {
  if (!editor.base) return;
  editor.ajustes = calcularMejora(editor.base);
  pintarAjustes();
  pedirVista();
  toast('Listo. Mantené apretado "Antes" para comparar; Restablecer lo deshace.');
});
/* Mantener apretado "Antes": la foto sin ajustes; al soltar, vuelve. */
function verAntes(mostrar) {
  if (!editor.base) return;
  if (mostrar) ponerEnLienzo(editor.base);
  else pintarVista();
}
$('editor-ver-antes').addEventListener('pointerdown', e => { e.preventDefault(); verAntes(true); });
$('editor-ver-antes').addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); verAntes(true); } });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'keyup']) $('editor-ver-antes').addEventListener(ev, () => verAntes(false));
// Elegir un recorte deja de completar con blanco: son dos formas distintas y se usa una.
for (const b of document.querySelectorAll('#editor [data-aspecto]')) b.addEventListener('click', () => { completarConBlanco(false); elegirAspecto(b.dataset.aspecto); });
$('editor-llenar').addEventListener('click', () => { completarConBlanco(false); elegirAspecto('1'); });
$('editor-blanco').addEventListener('click', () => completarConBlanco(!editor.completar));
for (const clave of Object.keys(AJUSTES_CERO)) {
  $(`aj-${clave}`).addEventListener('input', e => {
    editor.ajustes[clave] = Number(e.target.value);
    e.target.nextElementSibling.textContent = e.target.value;
    pedirVista();
  });
}
// Doble toque en el control: vuelve a cero.
for (const clave of Object.keys(AJUSTES_CERO)) {
  $(`aj-${clave}`).addEventListener('dblclick', e => {
    e.target.value = 0;
    e.target.dispatchEvent(new Event('input'));
  });
}

$('editor-original').addEventListener('click', () => {
  const f = fotosDelEditor()[editor.idx];
  if (!f?.original) return;
  f.dataUrl = f.original;
  if (f.zonaOriginal) f.zona = f.zonaOriginal; else delete f.zona;
  delete f.original;
  delete f.zonaOriginal;
  delete f.id;
  $('editor').close();
  cambioEnFotos({ portada: editor.idx === 0 });
  toast('Volviste a la foto original.');
});

function moverDesdeEditor(de, a) {
  if (editor.destino) { const l = fotosDelEditor(); if (l[de] && a >= 0 && a < l.length) l.splice(a, 0, ...l.splice(de, 1)); }
  else moverFoto(de, a);
  editor.idx = a;
  cambioEnFotos({ portada: de === 0 || a === 0 });
  pintarOrden();
}
$('editor-antes').addEventListener('click', () => moverDesdeEditor(editor.idx, editor.idx - 1));
$('editor-despues').addEventListener('click', () => moverDesdeEditor(editor.idx, editor.idx + 1));
$('editor-portada').addEventListener('click', () => moverDesdeEditor(editor.idx, 0));
$('editor-sacar').addEventListener('click', () => {
  const fotos = fotosDelEditor();
  if (editor.destino && fotos.length < 2) return;   // una publicación no puede quedar sin fotos
  fotos.splice(editor.idx, 1);
  $('editor').close();
  cambioEnFotos({ portada: editor.idx === 0 });
  toast('Foto sacada.');
});

// Al girar la ventana o cambiar el tamaño, la vista se recalcula.
addEventListener('resize', () => { if ($('editor').open && editor.trabajo) armarVista(); });
