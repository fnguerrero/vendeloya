/* ============================================================
   avisos.js — los avisos de preguntas, ventas y mensajes nuevos:
   dispositivos anotados, qué ya se avisó y el envío. La consulta a
   MercadoLibre y el token están en worker.js.

   En el KV:
     push:vapid     el par de claves (la privada no sale de acá)
     push:subs      los dispositivos anotados, con los tipos que quiere cada uno
     push:avisadas  los ids de las preguntas ya avisadas, y nada más
     push:ventas    desde cuándo se avisan ventas y los ids ya avisados
     push:mensajes  lo mismo para mensajes, más cuántos sin leer tiene cada conversación
     push:fallo     por qué falló la última revisión (solo mientras siga fallando)

   De quien compra o pregunta no se guarda ni se manda nada.

   Se escribe solo cuando algo cambia (el plan gratis tiene un tope de
   escrituras por día y esto corre cada 10 minutos).
   ============================================================ */

import { generarVapid, endpointValido, clavesValidas, enviar } from './webpush.js';

const VAPID = 'push:vapid';
const SUBS = 'push:subs';
const AVISADAS = 'push:avisadas';
const FALLO = 'push:fallo';
const ESTADO = { ventas: 'push:ventas', mensajes: 'push:mensajes' };

/* Un Worker hace hasta 50 pedidos por invocación (plan gratis): 30 envíos como mucho (entre todos los tipos) y hasta 5
   conversaciones leídas dejan lugar para el token y las consultas. */
export const MAX_DISPOSITIVOS = 5;
export const MAX_AVISOS_POR_VUELTA = 5;
export const MAX_ENVIOS_POR_VUELTA = 30;
export const MAX_CONVERSACIONES_POR_VUELTA = 5;
export const MAX_AVISADAS = 500;

/* Lo anotado antes de que hubiera tipos solo quería preguntas: ventas y mensajes se activan tildándolos. */
const SOLO_PREGUNTAS = { preguntas: true, ventas: false, mensajes: false };
export const tiposDe = s => s?.tipos || SOLO_PREGUNTAS;
const leerTipos = t => (t && typeof t === 'object' ? { preguntas: !!t.preguntas, ventas: !!t.ventas, mensajes: !!t.mensajes } : null);

const MIN = 60 * 1000;
/* El refresh token es de un solo uso y la app renueva recién cuando el token «vence». Para no pisarse, el cron renueva
   ANTES (nunca en los 2 últimos minutos: el KV tarda hasta uno en propagar el token nuevo) y no toca uno recién vencido,
   que es el momento de la app. Si quedó vencido un buen rato es que nadie lo renovó: ahí sí. */
export const ADELANTO = 22 * MIN;   // con una vuelta cada 10 minutos, entran dos intentos
export const MARGEN = 2 * MIN;
export const GRACIA = 15 * MIN;

/** Qué puede hacer el cron con un token que vence en `vence`: 'usar', 'renovar' o 'esperar' a la próxima vuelta. */
export function momentoDelToken(vence, ahora) {
  const falta = vence - ahora;
  if (falta > ADELANTO) return 'usar';
  if (falta > MARGEN) return 'renovar';
  return falta < -GRACIA ? 'renovar' : 'esperar';
}

const err = (mensaje, status) => Object.assign(new Error(mensaje), { status });

/* ---------- claves y dispositivos ---------- */

export const vapidGuardado = env => env.KV.get(VAPID, 'json');

let generando = null;
/** La clave PÚBLICA, que es lo único que sale (el par se genera la primera vez), y el `fallo` de la revisión si lo hay. */
export async function clavePublica(env) {
  const fallo = await env.KV.get(FALLO);
  const con = clave => ({ clave, ...(fallo ? { fallo } : {}) });
  const guardado = await vapidGuardado(env);
  if (guardado) return con(guardado.publica);
  generando ||= (async () => {
    try {
      const nuevo = await generarVapid();
      await env.KV.put(VAPID, JSON.stringify(nuevo));
      return nuevo.publica;
    } finally { generando = null; }
  })();
  return con(await generando);
}

/** Anota por qué falló la revisión de preguntas, o que anduvo (''). Escribe solo cuando cambia. */
export async function anotarRevision(env, motivo) {
  if (((await env.KV.get(FALLO)) || '') === motivo) return;
  if (motivo) await env.KV.put(FALLO, motivo);
  else await env.KV.delete(FALLO);
}

export async function suscripciones(env) {
  return (await env.KV.get(SUBS, 'json')) || [];
}

export async function suscribir(env, cuerpo) {
  const { endpoint, keys } = cuerpo || {};
  if (!endpointValido(endpoint)) throw err('La dirección de avisos de este navegador no es de un servicio conocido.', 400);
  if (!(await clavesValidas(keys?.p256dh, keys?.auth))) throw err('Las claves de avisos de este navegador no son válidas.', 400);
  const lista = await suscripciones(env);
  const previa = lista.find(s => s.endpoint === endpoint);
  // Sin `tipos` en el pedido (es el «sigo acá» de cada vez que se abre la app) queda lo que ya había elegido.
  const tipos = leerTipos(cuerpo.tipos) || previa?.tipos || null;
  const nueva = { endpoint, p256dh: keys.p256dh, auth: keys.auth, ...(tipos ? { tipos } : {}) };
  if (previa && previa.p256dh === nueva.p256dh && previa.auth === nueva.auth && JSON.stringify(previa.tipos || null) === JSON.stringify(tipos)) {
    return { ok: true, dispositivos: lista.length, tipos: tiposDe(previa) };
  }
  // Si se llena, sale el más viejo.
  const quedan = [...lista.filter(s => s.endpoint !== endpoint), nueva].slice(-MAX_DISPOSITIVOS);
  // Al activar ventas o mensajes (nadie los tenía) se arranca desde ahora: lo viejo no se avisa.
  for (const tipo of Object.keys(ESTADO)) {
    if (quedan.some(s => tiposDe(s)[tipo]) && !lista.some(s => tiposDe(s)[tipo])) await guardarEstado(env, tipo, estadoNuevo());
  }
  await env.KV.put(SUBS, JSON.stringify(quedan));
  return { ok: true, dispositivos: quedan.length, tipos: tiposDe(nueva) };
}

/** Saca de la lista esas direcciones. Relee antes, para no pisar un alta hecha mientras tanto. */
async function borrar(env, endpoints) {
  const lista = await suscripciones(env);
  const quedan = lista.filter(s => !endpoints.includes(s.endpoint));
  if (quedan.length !== lista.length) await env.KV.put(SUBS, JSON.stringify(quedan));
  return quedan.length;
}

export async function desuscribir(env, cuerpo) {
  if (typeof cuerpo?.endpoint !== 'string') throw err('Falta la dirección de avisos de este dispositivo.', 400);
  return { ok: true, dispositivos: await borrar(env, [cuerpo.endpoint]) };
}

/* ---------- envío ---------- */

const deBaja = status => status === 404 || status === 410;
const entregado = status => status >= 200 && status < 300;

/** Un aviso a cada dispositivo. En el log va solo el estado y el servicio: la dirección completa sirve para mandarle avisos. */
async function mandar(destinos, aviso, vapid) {
  const mensaje = JSON.stringify(aviso);
  const estados = await Promise.all(destinos.map(async s => {
    const status = await enviar(s, mensaje, vapid);
    if (!entregado(status)) console.log('aviso', status, new URL(s.endpoint).hostname);
    return { endpoint: s.endpoint, status };
  }));
  return {
    entregados: estados.filter(e => entregado(e.status)).length,
    muertas: estados.filter(e => deBaja(e.status)).map(e => e.endpoint),
    estados
  };
}

export async function prueba(env, cuerpo) {
  const sub = (await suscripciones(env)).find(s => s.endpoint === cuerpo?.endpoint);
  const vapid = await vapidGuardado(env);
  if (!sub || !vapid) throw err('Este dispositivo no está anotado para recibir avisos: activalos de nuevo.', 410);
  const r = await mandar([sub], { titulo: 'VendeloYa', texto: 'Aviso de prueba: así te van a llegar los avisos.', tag: 'prueba', prueba: true }, vapid);
  if (r.muertas.length) {
    await borrar(env, r.muertas);
    throw err('El servicio de avisos dio de baja este dispositivo: activalos de nuevo.', 410);
  }
  if (!r.entregados) throw err(`El servicio de avisos no aceptó el aviso (${r.estados[0].status || 'sin respuesta'}). Probá de nuevo en un rato.`, 502);
  return { ok: true };
}

/* ---------- preguntas nuevas ---------- */

async function avisadas(env) {
  return (await env.KV.get(AVISADAS, 'json')) || [];
}

/** De las preguntas sin responder, las que todavía no se avisaron: las más viejas primero y con tope por vuelta. */
export async function sinAvisar(env, preguntas, max = MAX_AVISOS_POR_VUELTA) {
  const ya = new Set(await avisadas(env));
  const vistas = new Set();
  return preguntas
    .filter(q => q?.id != null && !ya.has(String(q.id)) && !vistas.has(String(q.id)) && vistas.add(String(q.id)))
    .sort((a, b) => String(a.date_created || '').localeCompare(String(b.date_created || '')))
    .slice(0, max);
}

const recortar = (t, max) => {
  const letras = [...String(t || '').replace(/\s+/g, ' ').trim()];   // por caracteres: no parte un emoji
  return letras.length > max ? `${letras.slice(0, max - 1).join('').trimEnd()}…` : letras.join('');
};

/** Lo que viaja en el aviso: la publicación y el comienzo de la pregunta. Nada de quien pregunta. */
export function avisoDePregunta(q, titulo, registroId) {
  return {
    titulo: recortar(titulo, 70) || 'Tu publicación',
    texto: `Pregunta nueva: ${recortar(q.text, 120)}`,
    tag: `pregunta-${q.id}`,
    registroId: registroId || ''
  };
}

/* ---------- ventas y mensajes nuevos ---------- */

export const estadoNuevo = (desde = new Date().toISOString()) => ({ desde, ids: [] });
export const estadoDe = (env, tipo) => env.KV.get(ESTADO[tipo], 'json');
export const guardarEstado = (env, tipo, estado) => env.KV.put(ESTADO[tipo], JSON.stringify({ ...estado, ids: estado.ids.slice(-MAX_AVISADAS) }));

/** Las compras pagadas desde que se activó el aviso que todavía no se avisaron, la más vieja primero. Un carrito es una
 *  sola (mismo pack_id). */
export function ventasNuevas(estado, ordenes) {
  const ya = new Set(estado.ids);
  const desde = Date.parse(estado.desde);
  const porVenta = new Map();
  for (const o of ordenes || []) {
    if (!o?.id || o.status !== 'paid') continue;
    const id = String(o.pack_id || o.id);
    const cuando = Date.parse(o.date_closed || o.date_created);
    if (ya.has(id) || !(cuando >= desde)) continue;
    const venta = porVenta.get(id) || { id, cuando, ordenes: [] };
    venta.ordenes.push(o);
    porVenta.set(id, venta);
  }
  return [...porVenta.values()].sort((a, b) => a.cuando - b.cuando);
}

/** Qué se vendió y por cuánto. Nada de quien compra. */
export function avisoDeVenta({ id, ordenes }) {
  const renglones = ordenes.flatMap(o => o.order_items || []);
  const primero = renglones[0];
  const total = ordenes.reduce((t, o) => t + (Number(o.total_amount) || 0), 0);
  return {
    titulo: 'Venta nueva',
    texto: [recortar(primero?.item?.title, 70) || 'Tenés una venta', primero?.quantity > 1 ? `${primero.quantity} u.` : '',
      renglones.length > 1 ? `y ${renglones.length - 1} más` : '', total > 0 ? `$ ${total.toLocaleString('es-AR')}` : ''].filter(Boolean).join(' · '),
    tag: `venta-${id}`,
    venta: id
  };
}

/** El aviso de un mensaje no lleva su texto: lo escribió quien compró y puede traer sus datos. */
export const avisoDeMensaje = id => ({ titulo: 'Mensaje nuevo', texto: 'Te escribieron en una venta. Tocá para leerlo.', tag: `mensaje-${id}`, venta: id });

/** Lo que devuelve /messages/unread → [{ id, cantidad }] por conversación. */
export function conversacionesSinLeer(datos) {
  return (Array.isArray(datos?.results) ? datos.results : []).map(r => ({
    id: /\/(?:packs|orders)\/(\d{1,25})(?:\/|$)/.exec(String(r?.resource || ''))?.[1],
    cantidad: Number(r?.count) || 0
  })).filter(c => c.id && c.cantidad > 0).sort((a, b) => a.id.localeCompare(b.id));   // siempre en el mismo orden: no se reescribe por eso
}

/**
 * Qué conversaciones se leen en esta vuelta (de a pocas): primero las que cambiaron su cantidad de sin leer; si sobra
 * lugar, las demás por turnos (pudo llegar uno justo después de leer otro, y la cantidad queda igual).
 */
export function conversacionesALeer(estado, conversaciones, vuelta, max = MAX_CONVERSACIONES_POR_VUELTA) {
  const girar = lista => (lista.length ? [...lista.slice((vuelta * max) % lista.length), ...lista.slice(0, (vuelta * max) % lista.length)] : lista);
  const cambio = c => estado.cuentas?.[c.id] !== c.cantidad;
  return [...girar(conversaciones.filter(cambio)), ...girar(conversaciones.filter(c => !cambio(c)))].slice(0, max);
}

/**
 * Anota las preguntas ya avisadas. Si el KV falla se reintenta una vez y el motivo queda en el log: sin anotar, la
 * próxima vuelta repite esos avisos. Devuelve si quedaron anotadas; no tira, para no dejar sin borrar los dispositivos de baja.
 */
async function anotarAvisadas(env, ids) {
  return reintentar(async () => env.KV.put(AVISADAS, JSON.stringify([...(await avisadas(env)), ...ids].slice(-MAX_AVISADAS))), 'las preguntas avisadas');
}

export async function reintentar(escribir, que) {
  for (let intento = 1; intento <= 2; intento++) {
    try {
      await escribir();
      return true;
    } catch (e) { console.log(`avisos: no se pudieron anotar ${que} (intento`, intento, 'de 2):', e.message); }
  }
  return false;
}

/**
 * Manda los avisos y anota como avisado (con `anotar`; sin él, como pregunta) cada uno que llegó al menos a un
 * dispositivo; el que no llegó a ninguno queda para la próxima vuelta. `lista` es [{ id, aviso }].
 */
export async function avisar(env, dispositivos, vapid, lista, anotar = ids => anotarAvisadas(env, ids)) {
  const hechas = [];
  let envios = 0;   // pedidos gastados, hayan llegado o no
  let vivos = dispositivos;
  const muertas = [];
  for (const { id, aviso } of lista) {
    if (!vivos.length) break;
    envios += vivos.length;
    const r = await mandar(vivos, aviso, vapid);
    if (r.entregados) hechas.push(String(id));
    if (r.muertas.length) {
      muertas.push(...r.muertas);
      vivos = vivos.filter(s => !r.muertas.includes(s.endpoint));
    }
  }
  const anotadas = hechas.length ? (await anotar(hechas)) !== false : true;
  if (muertas.length) await borrar(env, muertas);
  return { avisadas: hechas.length, anotadas, hechas, muertas, envios };
}
