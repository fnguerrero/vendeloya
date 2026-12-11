/* ============================================================
   registros.js — historial y borradores, en el KV del Worker.

   Un registro por producto analizado:
     reg:<id>   todo: fotos, análisis, lo editado en la revisión, estado
                y, si salió, el id y el link de la publicación.
     regs       el índice para el historial: solo lo que se muestra en la
                lista (título, precio, estado, miniatura), más nuevo primero.

   Está en la nube y no en el navegador para que lo empezado en la PC se
   pueda terminar en el celu, y para que recargar la página no borre nada.
   ============================================================ */

import { resumenRegistro, actualizarIndice, costosDeRegistro, MAX_HISTORIAL } from './logica.js';

const ID_VALIDO = /^[a-zA-Z0-9-]{8,64}$/;
const CAMPOS = ['fotos', 'thumb', 'analisis', 'publicacion', 'estado', 'ml'];

const err = (mensaje, status) => Object.assign(new Error(mensaje), { status });

function validarId(id) {
  if (!ID_VALIDO.test(id || '')) throw err('Id de registro inválido.', 400);
}

async function indice(env) {
  return (await env.KV.get('regs', 'json')) || [];
}

export async function listar(env) {
  return { registros: await indice(env) };
}

export async function leer(env, id) {
  validarId(id);
  const reg = await env.KV.get(`reg:${id}`, 'json');
  if (!reg) throw err('Ese registro ya no existe.', 404);
  return reg;
}

/** Crea o actualiza: solo pisa los campos que vienen. Las fotos no se reenvían en cada guardado. */
export async function guardar(env, id, cambios) {
  validarId(id);
  const previo = (await env.KV.get(`reg:${id}`, 'json')) || { id, creado: new Date().toISOString() };
  const reg = { ...previo };
  for (const c of CAMPOS) if (c in cambios) reg[c] = cambios[c];
  reg.actualizado = new Date().toISOString();
  await env.KV.put(`reg:${id}`, JSON.stringify(reg));
  await env.KV.put('regs', JSON.stringify(actualizarIndice(await indice(env), resumenRegistro(reg))));
  return { ok: true, id, actualizado: reg.actualizado };
}

/** Las publicadas con su id de MercadoLibre. Los índices viejos no lo traían:
 *  se completa leyendo el registro una sola vez y se guarda en el índice. */
export async function publicadas(env) {
  const idx = await indice(env);
  let cambio = false;
  for (const r of idx) {
    if (r.estado !== 'publicada' || r.mlId !== undefined) continue;
    const reg = await env.KV.get(`reg:${r.id}`, 'json');
    r.mlId = reg?.ml?.id || null;
    cambio = true;
  }
  if (cambio) await env.KV.put('regs', JSON.stringify(idx));
  return idx.filter(r => r.estado === 'publicada' && r.mlId).map(r => ({ id: r.id, mlId: r.mlId, mlItems: r.mlItems || null }));
}

/**
 * El costo y el envío cargados en esos registros (Map id → { costo, envio, gratis }). Salen del índice; si es de antes y no
 * los trae, el registro se lee una vez y quedan anotados.
 */
export async function costosDe(env, ids) {
  const res = new Map();
  const leidos = new Map();
  for (const r of await indice(env)) {
    if (!ids.has(r.id)) continue;
    if (r.costos !== undefined) { res.set(r.id, r.costos); continue; }
    const reg = await env.KV.get(`reg:${r.id}`, 'json');
    if (reg) leidos.set(r.id, costosDeRegistro(reg.publicacion));
  }
  if (!leidos.size) return res;
  for (const [id, costos] of leidos) res.set(id, costos);
  // Leer los registros tarda: se anota sobre el índice de ahora, no sobre el de antes.
  try {
    const idx = await indice(env);
    for (const r of idx) if (r.costos === undefined && leidos.has(r.id)) r.costos = leidos.get(r.id);
    await env.KV.put('regs', JSON.stringify(idx));
  } catch { console.log('costos: no se pudieron anotar en el historial'); }
  return res;
}

/** Cuántos registros más entran en el historial sin empujar afuera a ninguno. */
export async function lugar(env) {
  return Math.max(0, MAX_HISTORIAL - (await indice(env)).length);
}

/**
 * Todos los ids de MercadoLibre que ya están en algún registro (uno por talle o color), para no importarlos de nuevo.
 * Mira el índice y también los registros que se cayeron de él por el tope, que siguen guardados. Los índices viejos
 * pueden no traer el detalle por talle: ese registro se lee una vez y queda anotado.
 */
export async function idsEnML(env) {
  await publicadas(env);   // completa el id principal de los índices viejos
  const idx = await indice(env);
  const ids = new Set();
  const sumar = (principal, items) => {
    if (principal) ids.add(principal);
    for (const i of items || []) if (i?.id) ids.add(i.id);
  };
  let cambio = false;
  for (const r of idx) {
    if (r.mlId && r.mlItems === undefined) {
      const reg = await env.KV.get(`reg:${r.id}`, 'json');
      const items = reg?.ml?.items || [];
      r.mlItems = items.length > 1 ? items.filter(i => i?.id).map(i => ({ talle: i.talle ?? null, ...(i.color ? { color: i.color } : {}), id: i.id })) : null;
      cambio = true;
    }
    sumar(r.mlId, r.mlItems);
  }
  if (cambio) await env.KV.put('regs', JSON.stringify(idx));
  const enIndice = new Set(idx.map(r => `reg:${r.id}`));
  let cursor;
  do {
    const pagina = await env.KV.list({ prefix: 'reg:', cursor });
    for (const { name } of pagina.keys) {
      if (enIndice.has(name)) continue;
      const reg = await env.KV.get(name, 'json');
      sumar(reg?.ml?.id, reg?.ml?.items);
    }
    cursor = pagina.list_complete ? undefined : pagina.cursor;
  } while (cursor);
  return ids;
}

/**
 * Suma registros nuevos enteros (importados de MercadoLibre). Nunca pisa uno que existe ni empuja a otro fuera del
 * historial. El índice se escribe una sola vez (KV admite una escritura por segundo en la misma clave); si esa
 * escritura falla, se deshace lo guardado para que no queden registros que no se ven.
 */
export async function agregar(env, nuevos) {
  const libres = await lugar(env);
  const res = { agregados: [], existentes: [], sinLugar: [], fallaron: [] };
  const resumenes = [];
  for (const reg of nuevos) {
    try {
      validarId(reg.id);
      if (await env.KV.get(`reg:${reg.id}`)) { res.existentes.push(reg.id); continue; }
      if (resumenes.length >= libres) { res.sinLugar.push(reg.id); continue; }
      await env.KV.put(`reg:${reg.id}`, JSON.stringify(reg));
      resumenes.push({ mlItems: null, ...resumenRegistro(reg) });
      res.agregados.push(reg.id);
    } catch (e) {
      res.fallaron.push({ id: reg.id, error: e.message });
    }
  }
  if (!resumenes.length) return res;
  try {
    const otros = (await indice(env)).filter(r => !res.agregados.includes(r.id));
    await env.KV.put('regs', JSON.stringify([...resumenes, ...otros]));
  } catch (e) {
    for (const id of res.agregados) await env.KV.delete(`reg:${id}`);
    throw err(`No se pudo guardar el historial: ${e.message}`, 500);
  }
  return res;
}

export async function borrar(env, id) {
  validarId(id);
  await env.KV.delete(`reg:${id}`);
  await env.KV.put('regs', JSON.stringify((await indice(env)).filter(r => r.id !== id)));
  return { ok: true };
}
