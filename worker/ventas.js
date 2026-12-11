/* ventas.js — lógica pura de las ventas y los mensajes de post-venta (sin red y sin KV).

   Los datos de quien compra solo pasan de MercadoLibre a la pantalla: no se guardan ni se registran.
   De cada venta se copia campo por campo lo que se muestra; teléfono, documento y dirección no se leen. */

import { itemsDeRegistro, bloqueoPorPermisos } from './logica.js';

export const MAX_MENSAJE = 350;   // lo que MercadoLibre le deja escribir al vendedor en post-venta

const err = (mensaje, status) => Object.assign(new Error(mensaje), { status });
const texto = v => (typeof v === 'string' ? v.trim() : '');
const numero = v => (Number.isFinite(v) ? v : null);

/** El mensaje que se va a enviar: sin espacios de los costados, ni vacío ni más largo de lo que entra. No se recorta. */
export function validarMensaje(crudo) {
  const t = texto(crudo).replace(/\r\n?/g, '\n');
  if (!t) throw err('Escribí el mensaje.', 400);
  if (t.length > MAX_MENSAJE) throw err(`El mensaje tiene ${t.length} caracteres y MercadoLibre acepta hasta ${MAX_MENSAJE}.`, 400);
  return t;
}

const PERMISOS = {
  ventas: { accion: 'leer las ventas', permiso: '«Venta y envíos de un producto» en Lectura' },
  leer: { accion: 'leer los mensajes', permiso: '«Comunicaciones pre y post venta» en Lectura y escritura' },
  enviar: { accion: 'enviar mensajes', permiso: '«Comunicaciones pre y post venta» en Lectura y escritura' }
};

export function mensajePermisoVentas(que) {
  const { accion, permiso } = PERMISOS[que];
  return `MercadoLibre no le deja a la app ${accion}: falta el permiso. En developers.mercadolibre.com.ar → Mis aplicaciones → tu app → Editar → Permisos, poné ${permiso}, guardá y después tocá «Volver a conectar» en Ajustes.`;
}

/** El mismo error, o el que explica qué permiso activar si MercadoLibre lo bloqueó por eso. */
export const errorDeVentas = (e, que) => (bloqueoPorPermisos(e) ? err(mensajePermisoVentas(que), 403) : e);

/** id de MercadoLibre → registro de la app y, si es una publicación con talles o colores, cuál es. `costos`: lo que se
 *  cargó en cada registro (para calcular cuánto queda de cada venta). */
export function indiceDeRegistros(publicadas, titulos = new Map(), costos = new Map()) {
  return new Map((publicadas || []).flatMap(p => itemsDeRegistro(p)
    .map(i => [i.id, { registroId: p.id, titulo: titulos.get(p.id) || null, talle: i.talle || null, color: i.color || null, costos: costos.get(p.id) || null }])));
}

/** La comisión de MercadoLibre de un renglón: `sale_fee` viene por unidad. null = no la mandó (no es cero). */
function comisionDe(renglon, cantidad) {
  const unidad = numero(renglon?.sale_fee);
  return unidad === null || unidad < 0 ? null : Math.round(unidad * cantidad * 100) / 100;
}

function variante(item, registro) {
  const deML = (item.variation_attributes || []).filter(a => a?.value_name).map(a => `${a.name || a.id}: ${a.value_name}`);
  if (deML.length) return deML.join(' · ');
  return [registro?.talle && `Talle: ${registro.talle}`, registro?.color && `Color: ${registro.color}`].filter(Boolean).join(' · ');
}

/** El pago: el aprobado manda; si no hay, el último intento. null = MercadoLibre no mandó pagos. */
function pagoDe(orden) {
  const estados = (orden.payments || []).map(p => p?.status).filter(Boolean);
  return estados.includes('approved') ? 'approved' : estados[estados.length - 1] || null;
}

/** El envío solo con lo que ya trae la búsqueda (el estado o las etiquetas): no se pide nada más. */
function envioDe(orden) {
  if (orden.shipping?.status) return orden.shipping.status;
  const etiqueta = ['delivered', 'not_delivered', 'no_shipping'].find(t => (orden.tags || []).includes(t)) || null;
  // La etiqueta not_delivered es «todavía no»; el estado de envío not_delivered es «falló la entrega».
  return etiqueta === 'not_delivered' ? 'sin_entregar' : etiqueta;
}

export function fichaVenta(orden, registrosPorMl = new Map()) {
  const id = String(orden.id);
  const conversacion = String(orden.pack_id || orden.id);
  const comprador = orden.buyer || {};
  return {
    id,
    conversacion,
    fecha: orden.date_created || orden.date_closed || null,
    estado: orden.status || null,
    pago: pagoDe(orden),
    envio: envioDe(orden),
    total: numero(orden.total_amount),
    comprador: [texto(comprador.first_name), texto(comprador.last_name)].filter(Boolean).join(' ') || texto(comprador.nickname),
    link: `https://www.mercadolibre.com.ar/ventas/${encodeURIComponent(conversacion)}/detalle`,
    productos: (orden.order_items || []).map(l => {
      const item = l?.item || {};
      const registro = registrosPorMl.get(item.id);
      const cantidad = numero(l?.quantity) ?? 1;
      return {
        mlId: item.id || null,
        titulo: item.title || registro?.titulo || item.id || 'Producto',
        variante: variante(item, registro),
        cantidad,
        precio: numero(l?.unit_price),
        registroId: registro?.registroId || null,
        comision: comisionDe(l, cantidad),
        ...(registro?.costos ? { costo: registro.costos.costo, costoEnvio: registro.costos.envio, envioGratis: registro.costos.gratis } : {})
      };
    })
  };
}

export function fichaMensaje(m, vendedorId) {
  return {
    id: String(m.id || ''),
    mio: String(m.from?.user_id) === String(vendedorId),
    texto: typeof m.text === 'string' ? m.text : String(m.text?.plain || ''),
    fecha: m.message_date?.created || m.message_date?.received || m.message_date?.available || m.date_created || null,
    adjuntos: Array.isArray(m.message_attachments) ? m.message_attachments.length : 0,
    moderado: m.message_moderation?.status === 'rejected'
  };
}

/** Del más viejo al más nuevo, como se lee una conversación. */
export const ordenarMensajes = lista => [...lista].sort((a, b) => (Date.parse(a.fecha) || 0) - (Date.parse(b.fecha) || 0));

/** Por qué MercadoLibre no deja escribir en la conversación (null = se puede). */
export function bloqueoDeConversacion(estado) {
  if (estado?.status !== 'blocked') return null;
  return estado.substatus || 'blocked';
}
