/* ============================================================
   avisos.js — «Aviso de preguntas nuevas»: dispositivos anotados,
   qué preguntas ya se avisaron y el envío. La consulta a MercadoLibre
   y el token están en worker.js.

   En el KV:
     push:vapid     el par de claves (la privada no sale de acá)
     push:subs      los dispositivos anotados
     push:avisadas  los ids de las preguntas ya avisadas, y nada más
     push:fallo     por qué falló la última revisión (solo mientras siga fallando)

   Se escribe solo cuando algo cambia (el plan gratis tiene un tope de
   escrituras por día y esto corre cada 10 minutos).
   ============================================================ */

import { generarVapid, endpointValido, clavesValidas, enviar } from './webpush.js';

const VAPID = 'push:vapid';
const SUBS = 'push:subs';
const AVISADAS = 'push:avisadas';
const FALLO = 'push:fallo';

/* 5 dispositivos × 5 preguntas = 25 envíos: entra en los 50 pedidos por invocación del plan gratis. */
export const MAX_DISPOSITIVOS = 5;
export const MAX_AVISOS_POR_VUELTA = 5;
export const MAX_AVISADAS = 500;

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
  const nueva = { endpoint, p256dh: keys.p256dh, auth: keys.auth };
  const lista = await suscripciones(env);
  const previa = lista.find(s => s.endpoint === endpoint);
  if (previa && previa.p256dh === nueva.p256dh && previa.auth === nueva.auth) return { ok: true, dispositivos: lista.length };
  // Si se llena, sale el más viejo.
  const quedan = [...lista.filter(s => s.endpoint !== endpoint), nueva].slice(-MAX_DISPOSITIVOS);
  await env.KV.put(SUBS, JSON.stringify(quedan));
  return { ok: true, dispositivos: quedan.length };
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
  const r = await mandar([sub], { titulo: 'VendeloYa', texto: 'Aviso de prueba: así te van a llegar las preguntas nuevas.', tag: 'prueba', prueba: true }, vapid);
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
export async function sinAvisar(env, preguntas) {
  const ya = new Set(await avisadas(env));
  const vistas = new Set();
  return preguntas
    .filter(q => q?.id != null && !ya.has(String(q.id)) && !vistas.has(String(q.id)) && vistas.add(String(q.id)))
    .sort((a, b) => String(a.date_created || '').localeCompare(String(b.date_created || '')))
    .slice(0, MAX_AVISOS_POR_VUELTA);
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

/**
 * Anota las preguntas ya avisadas. Si el KV falla se reintenta una vez y el motivo queda en el log: sin anotar, la
 * próxima vuelta repite esos avisos. Devuelve si quedaron anotadas; no tira, para no dejar sin borrar los dispositivos de baja.
 */
async function anotarAvisadas(env, ids) {
  for (let intento = 1; intento <= 2; intento++) {
    try {
      await env.KV.put(AVISADAS, JSON.stringify([...(await avisadas(env)), ...ids].slice(-MAX_AVISADAS)));
      return true;
    } catch (e) { console.log('avisos: no se pudieron anotar las preguntas avisadas (intento', intento, 'de 2):', e.message); }
  }
  return false;
}

/**
 * Manda los avisos y anota como avisada cada pregunta que llegó al menos a un dispositivo; la que no llegó a ninguno
 * queda para la próxima vuelta. `lista` es [{ id, aviso }].
 */
export async function avisar(env, dispositivos, vapid, lista) {
  const hechas = [];
  let vivos = dispositivos;
  const muertas = [];
  for (const { id, aviso } of lista) {
    if (!vivos.length) break;
    const r = await mandar(vivos, aviso, vapid);
    if (r.entregados) hechas.push(String(id));
    if (r.muertas.length) {
      muertas.push(...r.muertas);
      vivos = vivos.filter(s => !r.muertas.includes(s.endpoint));
    }
  }
  const anotadas = hechas.length ? await anotarAvisadas(env, hechas) : true;
  if (muertas.length) await borrar(env, muertas);
  return { avisadas: hechas.length, anotadas };
}
