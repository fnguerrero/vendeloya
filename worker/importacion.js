/* ============================================================
   importacion.js — convierte publicaciones que ya existen en MercadoLibre
   en registros del historial, con la misma forma que los que arma la app.
   Sin red ni KV (se prueba con node): quien trae los datos es worker.js.
   ============================================================ */

import { elegirAtributos, aplicarDefaults, estadoPublicacion } from './logica.js';

const MAX_FOTOS = 6;

export const idItemValido = id => /^MLA\d{6,}$/.test(String(id));

/** Las que se borraron en MercadoLibre siguen saliendo en la búsqueda: no se ofrecen. */
export const itemEliminado = item => (item?.sub_status || []).includes('deleted');

const atributoDe = (item, id) => String((item?.attributes || []).find(a => a.id === id)?.value_name ?? '').trim();

/** Solo direcciones web, y siempre por https (la app se sirve por https y MercadoLibre a veces las da en http). */
export function urlSegura(url) {
  const u = String(url || '').trim();
  return /^https?:\/\//i.test(u) ? u.replace(/^http:/i, 'https:') : '';
}

const miniaturaDe = item => urlSegura(item?.secure_thumbnail) || urlSegura(item?.thumbnail);

/**
 * La clave de familia: publicaciones con el mismo family_name (User Products) y la misma categoría que se distinguen
 * por talle o color. Sin family_name, o sin talle ni color, cada publicación va por su cuenta (null).
 */
export function familiaDe(item) {
  const nombre = String(item?.family_name || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!nombre || !(atributoDe(item, 'SIZE') || atributoDe(item, 'COLOR'))) return null;
  return `${item.category_id || ''}|${nombre}`;
}

/** Lo que muestra el diálogo de importar por cada publicación. */
export function fichaImportable(item) {
  return {
    id: item.id,
    titulo: String(item.family_name || item.title || item.id),
    precio: Number(item.price) || 0,
    estado: estadoPublicacion(item),
    miniatura: miniaturaDe(item),
    permalink: urlSegura(item.permalink),
    familia: familiaDe(item),
    talle: atributoDe(item, 'SIZE') || null,
    color: atributoDe(item, 'COLOR') || null
  };
}

const ORDEN_ESTADO = ['activa', 'en_revision', 'pausada', 'vendida', 'finalizada'];
const rango = item => { const i = ORDEN_ESTADO.indexOf(estadoPublicacion(item)); return i < 0 ? ORDEN_ESTADO.length : i; };
const comparar = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true });

/**
 * Los ítems → un grupo por registro. Una familia va junta; si dos ítems de la familia tienen el mismo talle y color
 * (una republicación, o la misma cosa en Clásica y Premium) no son variantes: van en registros separados.
 * Dentro de cada grupo, primero las que están en venta (la primera es la principal del registro).
 */
export function agruparItems(items) {
  const grupos = [];
  const porFamilia = new Map();   // familia → [{ grupo, vistas }]
  const ordenados = items.map((item, i) => ({ item, i })).sort((a, b) => rango(a.item) - rango(b.item) || a.i - b.i);
  for (const { item, i } of ordenados) {
    const familia = familiaDe(item);
    if (!familia) { grupos.push({ orden: i, items: [item] }); continue; }
    const variante = `${atributoDe(item, 'SIZE').toLowerCase()}|${atributoDe(item, 'COLOR').toLowerCase()}`;
    const tandas = porFamilia.get(familia) || [];
    porFamilia.set(familia, tandas);
    let tanda = tandas.find(t => !t.vistas.has(variante));
    if (!tanda) {
      tanda = { grupo: { orden: i, items: [] }, vistas: new Set() };
      tandas.push(tanda);
      grupos.push(tanda.grupo);
    }
    tanda.vistas.add(variante);
    tanda.grupo.items.push(item);
    tanda.grupo.orden = Math.min(tanda.grupo.orden, i);
  }
  return grupos.sort((a, b) => a.orden - b.orden).map(g => g.items.sort((a, b) => rango(a) - rango(b)
    || comparar(atributoDe(a, 'SIZE'), atributoDe(b, 'SIZE')) || comparar(atributoDe(a, 'COLOR'), atributoDe(b, 'COLOR'))));
}

/* Lo que MercadoLibre pone o calcula solo, o que la app maneja aparte: no va a la ficha. */
const NO_VA_A_LA_FICHA = /^(ITEM_CONDITION|EMPTY_GTIN_REASON|SELLER_SKU|SIZE_GRID_ID|SIZE_GRID_ROW_ID)$|^(SELLER_)?PACKAGE_/;

/** La ficha de la categoría con los valores que tiene la publicación, como la que arma la app al analizar. */
function atributosDeItem(item, atributosML, condicion) {
  const valores = new Map((item.attributes || []).filter(a => a?.id && String(a.value_name ?? '').trim()).map(a => [a.id, { nombre: a.name || a.id, valor: String(a.value_name).trim() }]));
  const base = elegirAtributos(atributosML || [], condicion);
  const lista = base.map(a => ({ ...a, valor: valores.get(a.id)?.valor || '' }));
  const puestos = new Set(lista.map(a => a.id));
  const deCategoria = new Map((atributosML || []).map(a => [a.id, a]));
  for (const [id, v] of valores) {
    if (puestos.has(id) || NO_VA_A_LA_FICHA.test(id)) continue;
    const c = deCategoria.get(id);
    // Con la ficha de la categoría a mano, solo entra lo que se puede volver a mandar.
    if (atributosML && (!c || c.tags?.read_only || c.tags?.fixed || c.tags?.inferred)) continue;
    lista.push({
      id, nombre: c?.name || v.nombre, tipo: c?.value_type || 'string', requerido: false,
      unidades: (c?.allowed_units || []).map(u => u.name),
      opciones: (c?.values || []).length <= 60 ? (c?.values || []).map(o => ({ id: o.id, nombre: o.name })) : [],
      valor: v.valor
    });
  }
  return aplicarDefaults(lista);
}

function condicionDe(item) {
  if (/reacondicionado/i.test(atributoDe(item, 'ITEM_CONDITION'))) return 'reacondicionado';
  return item.condition === 'new' ? 'nuevo' : 'usado';
}

/** Peso (g) y medidas (cm) como los escribe la app: de los atributos SELLER_PACKAGE_* o de shipping.dimensions ("AltoxAnchoxLargo,peso"). */
function paqueteDe(item) {
  const numero = id => atributoDe(item, id).replace(/\s*(g|cm)$/i, '');
  const p = { pesoG: numero('SELLER_PACKAGE_WEIGHT'), largoCm: numero('SELLER_PACKAGE_LENGTH'), anchoCm: numero('SELLER_PACKAGE_WIDTH'), altoCm: numero('SELLER_PACKAGE_HEIGHT') };
  if (Object.values(p).some(Boolean)) return p;
  const m = /^(\d+)x(\d+)x(\d+),(\d+)$/.exec(item.shipping?.dimensions || '');
  return m ? { altoCm: m[1], anchoCm: m[2], largoCm: m[3], pesoG: m[4] } : p;
}

const ventaDe = item => {
  const modo = item.shipping?.mode;
  const garantia = String((item.sale_terms || []).find(t => t.id === 'WARRANTY_TYPE')?.value_name || '');
  return {
    envio: modo === 'me2' ? 'me2' : modo === 'not_specified' && item.shipping?.local_pick_up ? 'retiro' : '',
    envioGratis: modo === 'me2' && !!item.shipping?.free_shipping,
    retiroTambien: modo === 'me2' && !!item.shipping?.local_pick_up,
    // Los dos valores que ofrece la app; cualquier otro ("de fábrica") queda sin informar para que se revise.
    garantia: ['Sin garantía', 'Garantía del vendedor'].includes(garantia) ? garantia : ''
  };
};

const TIPOS = [{ id: 'gold_special', nombre: 'Clásica' }, { id: 'gold_pro', nombre: 'Premium' }, { id: 'free', nombre: 'Gratuita' }];
const cantidadDe = item => (item.available_quantity > 0 ? item.available_quantity : 1);

/** Las fotos de todo el grupo sin repetir (las de la principal primero), hasta las que admite la app. */
function fotosDeGrupo(items) {
  const fotos = new Map();
  for (const item of items) {
    for (const f of item.pictures || []) {
      const url = urlSegura(f.secure_url) || urlSegura(f.url);
      if (url && fotos.size < MAX_FOTOS && !fotos.has(f.id || url)) fotos.set(f.id || url, { ...(f.id ? { id: f.id } : {}), dataUrl: url });
    }
  }
  return fotos;
}

/**
 * Un grupo de ítems (ver agruparItems) → el registro del historial, publicado.
 * `categoria` es { datos, atributos }: las respuestas de /categories/{id} y /categories/{id}/attributes (o null si fallaron).
 * Las fotos quedan como direcciones de MercadoLibre; la app las baja recién si se hace "otra igual".
 */
export function registroImportado(items, { descripcion = '', categoria = {}, ahora = new Date().toISOString() } = {}) {
  const principal = items[0];
  const titulo = String(principal.family_name || principal.title || principal.id);
  const condicion = condicionDe(principal);
  const precio = Number(principal.price) || 0;
  const tipo = principal.listing_type_id || 'gold_special';
  const atributos = atributosDeItem(principal, categoria.atributos, condicion);
  const cat = categoria.datos;
  const ficha = {
    id: principal.category_id,
    nombre: (cat?.path_from_root || []).map(c => c.name).join(' › ') || cat?.name || principal.category_id,
    maxTitulo: cat?.settings?.max_title_length || Math.max(60, titulo.length),
    precioMinimo: cat?.settings?.minimum_price || 0,
    maxFotos: cat?.settings?.max_pictures_per_item || MAX_FOTOS,
    pideGtin: (categoria.atributos || []).some(a => a.id === 'EMPTY_GTIN_REASON'),
    atributos,
    tiposPublicacion: TIPOS.some(t => t.id === tipo) ? TIPOS : [...TIPOS, { id: tipo, nombre: tipo }]
  };
  const venta = ventaDe(principal);
  const fotos = fotosDeGrupo(items);
  const claves = [...fotos.keys()];
  const talles = items.length < 2 ? [] : items.map(item => {
    const talle = atributoDe(item, 'SIZE');
    const color = atributoDe(item, 'COLOR');
    const suyas = [...new Set((item.pictures || []).map(f => claves.indexOf(f.id || urlSegura(f.secure_url) || urlSegura(f.url))))].filter(i => i >= 0).sort((a, b) => a - b);
    return {
      ...(talle ? { talle } : {}), ...(color ? { color } : {}), cantidad: cantidadDe(item),
      ...(Number(item.price) > 0 && Number(item.price) !== precio ? { precio: Number(item.price) } : {}),
      ...(suyas.length && suyas.length < claves.length ? { fotos: suyas } : {})
    };
  });
  const comun = { titulo, condicion, precio, descripcion, tipoPublicacion: tipo, categoria: principal.category_id, garantia: venta.garantia, envio: venta.envio };
  const link = urlSegura(principal.permalink);
  return {
    id: `ml-${principal.id}`,
    creado: principal.date_created || ahora,
    actualizado: ahora,
    estado: 'publicada',
    thumb: miniaturaDe(principal) || [...fotos.values()][0]?.dataUrl || '',
    fotos: [...fotos.values()],
    analisis: {
      origen: 'importada',
      identificacion: {
        importada: true, producto: titulo, marca: atributoDe(principal, 'BRAND'), modelo: atributoDe(principal, 'MODEL'), condicion, busqueda: titulo,
        codigo_barras: atributoDe(principal, 'GTIN'), estado_detalle: 'Importada de MercadoLibre: la IA no la analizó.', advertencias: []
      },
      categorias: [{ id: ficha.id, nombre: ficha.nombre }],
      categoria: ficha,
      atributos,
      precio: { valor: precio, fuente: 'importada', min: precio, max: precio },
      userProducts: !!principal.family_name,
      propuesta: comun
    },
    publicacion: {
      ...comun,
      cantidad: cantidadDe(principal),
      talles,
      garantiaTiempo: venta.garantia === 'Garantía del vendedor' ? '30 días' : '',
      envioGratis: venta.envioGratis,
      retiroTambien: venta.retiroTambien,
      paquete: paqueteDe(principal),
      nota: '', costo: 0, costoEnvio: 0, comisionManual: '',
      maxTitulo: ficha.maxTitulo,
      pideGtin: ficha.pideGtin,
      categoriaDatos: ficha,
      atributos
    },
    ml: {
      id: principal.id,
      permalink: link,
      ...(items.length > 1 ? { items: items.map(i => ({ talle: atributoDe(i, 'SIZE') || null, color: atributoDe(i, 'COLOR') || null, id: i.id, permalink: urlSegura(i.permalink), estado: i.status })) } : {})
    }
  };
}
