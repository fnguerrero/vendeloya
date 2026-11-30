/* ============================================================
   webpush.js — Web Push estándar con WebCrypto, sin dependencias.

     RFC 8291  cifrado del mensaje para ese navegador (aes128gcm)
     RFC 8292  VAPID: el Worker se identifica ante el servicio de push

   Y la lista de servicios a los que se les puede mandar: la dirección
   la manda el navegador, así que no puede ser cualquiera.
   ============================================================ */

const texto = t => new TextEncoder().encode(t);

export const aB64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Base64url (con o sin relleno) → bytes; null si no lo es. */
export function deB64u(t) {
  if (typeof t !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(t)) return null;
  const limpio = t.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  try { return Uint8Array.from(atob(limpio), c => c.charCodeAt(0)); } catch { return null; }
}

function unir(...partes) {
  const todo = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let i = 0;
  for (const p of partes) { todo.set(p, i); i += p.length; }
  return todo;
}

/* ---------- a quién se le puede mandar ---------- */

const HOSTS = ['fcm.googleapis.com', 'android.googleapis.com'];                 // Chrome, Edge y Samsung en Android
const SUFIJOS = ['.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com']; // Firefox, Safari/iOS, Edge en Windows
const MAX_ENDPOINT = 1000;

/** ¿Es una dirección https de un servicio de push conocido, sin usuario ni puerto raro? */
export function endpointValido(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT) return false;
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
  return HOSTS.includes(u.hostname) || SUFIJOS.some(s => u.hostname.length > s.length && u.hostname.endsWith(s));
}

/** Las claves que manda el navegador: punto P-256 sin comprimir y 16 bytes de secreto. */
export async function clavesValidas(p256dh, auth) {
  const punto = deB64u(p256dh), secreto = deB64u(auth);
  if (!punto || punto.length !== 65 || punto[0] !== 4 || !secreto || secreto.length !== 16) return false;
  try { await crypto.subtle.importKey('raw', punto, { name: 'ECDH', namedCurve: 'P-256' }, false, []); return true; } catch { return false; }
}

/* ---------- cifrado (RFC 8291) ---------- */

const TAMANO_REGISTRO = 4096;

async function hkdf(sal, material, info, bytes) {
  const clave = await crypto.subtle.importKey('raw', material, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sal, info }, clave, bytes * 8));
}

/**
 * El cuerpo del pedido al servicio de push: encabezado (sal, tamaño de registro, clave efímera) y el mensaje cifrado
 * para ese suscriptor. `fijos` ({ sal, privada, publica }) solo lo usan los tests, para comparar con el vector del RFC.
 */
export async function cifrar({ p256dh, auth }, mensaje, fijos = {}) {
  const claro = typeof mensaje === 'string' ? texto(mensaje) : mensaje;
  // Un solo registro: mensaje + 1 byte de cierre + 16 de la etiqueta, y el cuerpo entero entra en 4096.
  if (claro.length > TAMANO_REGISTRO - 86 - 17) throw new Error('El aviso es demasiado largo.');
  const delNavegador = deB64u(p256dh);
  const secreto = deB64u(auth);
  const sal = fijos.sal || crypto.getRandomValues(new Uint8Array(16));
  let { privada, publica } = fijos;
  if (!privada) {
    const par = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    privada = par.privateKey;
    publica = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  }
  const suya = await crypto.subtle.importKey('raw', delNavegador, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const compartido = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: suya }, privada, 256));
  const material = await hkdf(secreto, compartido, unir(texto('WebPush: info\0'), delNavegador, publica), 32);
  const clave = await hkdf(sal, material, texto('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(sal, material, texto('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', clave, 'AES-GCM', false, ['encrypt']);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, unir(claro, new Uint8Array([2]))));
  const encabezado = new Uint8Array(21);
  encabezado.set(sal, 0);
  new DataView(encabezado.buffer).setUint32(16, TAMANO_REGISTRO);
  encabezado[20] = publica.length;
  return unir(encabezado, publica, cifrado);
}

/* ---------- VAPID (RFC 8292) ---------- */

/** Quién manda: lo piden los servicios de push (Apple exige https: o mailto:). */
const CONTACTO = 'https://vendeloya-app.fnguerrero.workers.dev';

export async function generarVapid() {
  const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return {
    publica: aB64u(await crypto.subtle.exportKey('raw', par.publicKey)),
    privada: await crypto.subtle.exportKey('jwk', par.privateKey)
  };
}

export async function cabeceraVapid(endpoint, vapid, ahora = Date.now()) {
  const parte = o => aB64u(texto(JSON.stringify(o)));
  const cuerpo = `${parte({ typ: 'JWT', alg: 'ES256' })}.${parte({ aud: new URL(endpoint).origin, exp: Math.floor(ahora / 1000) + 12 * 3600, sub: CONTACTO })}`;
  const clave = await crypto.subtle.importKey('jwk', vapid.privada, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const firma = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, clave, texto(cuerpo));
  return `vapid t=${cuerpo}.${aB64u(firma)}, k=${vapid.publica}`;
}

/* ---------- envío ---------- */

const UN_DIA = 86400;

/** Manda UN aviso a UN dispositivo y devuelve el estado HTTP (0 = no se pudo llegar). No sigue redirecciones. */
export async function enviar(sub, mensaje, vapid) {
  if (!endpointValido(sub.endpoint)) return 0;
  try {
    const res = await fetch(sub.endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        authorization: await cabeceraVapid(sub.endpoint, vapid),
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        ttl: String(UN_DIA),
        urgency: 'high'
      },
      body: await cifrar(sub, mensaje)
    });
    return res.status;
  } catch { return 0; }
}
