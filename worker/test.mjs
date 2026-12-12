/* Tests de logica.js, sin red: node test.mjs
   fixtures/attrs-MLA5232.json son los atributos reales de "Taladros › De Mano",
   bajados de /categories/MLA5232/attributes el 17/10/2026. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  elegirAtributos, atributoParaML, recortarTitulo, limpiarDescripcion,
  armarItem, faltantes, precioDeReferencia, redondearPrecio, erroresML, gtinValido, aplicarGtin, separarCausas, resumenRegistro, actualizarIndice, aplicarDefaults,
  estadoPublicacion, armarSeguimiento, cambioPublicacion, validarRespuesta, elegirParecidos,
  leerComisiones, calcularGanancia, precioDeEquilibrio,
  leerPaquete, paqueteParaML, aCentimetros, aGramos, parsearNumero, parsearMonto, validarPaquete,
  huellaItem, paraHuella, marcarValidado, estaValidado, gastarValidacion, leerVisitas,
  requisitosDeGuia, armarBusquedaGuia, elegirGuia, filaDeGuia, tallesDeGuia, aplicarGuia,
  validarDescripcion, limpiarTalles, conTalle, MAX_TALLES, itemsDeRegistro, juntarSeguimiento, limpiarVariantes, conVariante, etiquetaVariante, fotosDeVariante, leerCondicionales
} from './logica.js';
import { fichaVenta, MAX_MENSAJE } from './ventas.js';

const attrs = JSON.parse(readFileSync(new URL('./fixtures/attrs-MLA5232.json', import.meta.url)));
let n = 0;
const test = (nombre, fn) => { fn(); n++; console.log('ok', nombre); };
const testA = async (nombre, fn) => { await fn(); n++; console.log('ok', nombre); };

test('elegirAtributos: obligatorios primero, nada read_only ni manejado aparte', () => {
  const elegidos = elegirAtributos(attrs, 'usado');
  const ids = elegidos.map(a => a.id);
  assert.ok(ids.includes('BRAND') && ids.includes('MODEL'));
  assert.ok(!ids.includes('ITEM_CONDITION') && !ids.includes('EMPTY_GTIN_REASON'));
  const ro = new Set(attrs.filter(a => a.tags?.read_only).map(a => a.id));
  assert.ok(ids.every(id => !ro.has(id)));
  const primerOpcional = elegidos.findIndex(a => !a.requerido);
  assert.ok(elegidos.slice(primerOpcional).every(a => !a.requerido));
  assert.ok(elegidos.filter(a => !a.requerido).length <= 12);
});

test('atributoParaML: matchea opciones sin importar acentos ni mayúsculas', () => {
  const attr = { id: 'COLOR', opciones: [{ id: '52049', nombre: 'Negro' }, { id: '1', nombre: 'Azul eléctrico' }] };
  assert.deepEqual(atributoParaML(attr, 'negro'), { id: 'COLOR', value_id: '52049', value_name: 'Negro' });
  assert.deepEqual(atributoParaML(attr, 'AZUL ELECTRICO'), { id: 'COLOR', value_id: '1', value_name: 'Azul eléctrico' });
  assert.deepEqual(atributoParaML(attr, 'Verde'), { id: 'COLOR', value_name: 'Verde' });
  assert.equal(atributoParaML(attr, '  '), null);
});

test('recortarTitulo: respeta el máximo sin cortar palabras', () => {
  const t = 'Taladro Percutor Inalámbrico Black And Decker 20v Con Maletín Y Dos Baterías';
  const r = recortarTitulo(t, 60);
  assert.ok(r.length <= 60);
  assert.ok(t.startsWith(r));
  assert.ok(!r.endsWith(' '));
  assert.equal(recortarTitulo('  Mate   de calabaza ', 60), 'Mate de calabaza');
});

test('limpiarDescripcion: saca HTML y emojis, deja saltos de línea', () => {
  assert.equal(limpiarDescripcion('Hola <b>mundo</b> 😀\n\n\n\nChau  \n'), 'Hola mundo\n\nChau');
});

const base = {
  titulo: 'Taladro Percutor Black And Decker 500w', categoria: 'MLA5232', precio: 45250,
  condicion: 'usado', fotos: ['111-MLA1_102026'], tipoPublicacion: 'gold_special', pideGtin: true,
  atributos: [
    { id: 'BRAND', nombre: 'Marca', requerido: true, valor: 'Black+Decker', opciones: [] },
    { id: 'COLOR', nombre: 'Color', requerido: false, valor: '', opciones: [] }
  ]
};

test('armarItem: modelo viejo manda title, modelo User Products manda family_name', () => {
  const viejo = armarItem(base, { userProducts: false });
  assert.equal(viejo.title, base.titulo);
  assert.equal(viejo.family_name, undefined);
  const nuevo = armarItem(base, { userProducts: true });
  assert.equal(nuevo.family_name, base.titulo);
  assert.equal(nuevo.title, undefined);
});

test('armarItem: condición, GTIN faltante, atributos vacíos y precio entero', () => {
  const item = armarItem(base, { userProducts: true });
  assert.equal(item.condition, 'used');
  assert.equal(item.price, 45250);
  assert.equal(item.currency_id, 'ARS');
  assert.deepEqual(item.pictures, [{ id: '111-MLA1_102026' }]);
  const porId = Object.fromEntries(item.attributes.map(a => [a.id, a]));
  assert.equal(porId.ITEM_CONDITION.value_name, 'Usado');
  assert.equal(porId.EMPTY_GTIN_REASON.value_name, 'El producto no tiene código registrado');
  assert.equal(porId.COLOR, undefined);
  const conGtin = armarItem({ ...base, atributos: [...base.atributos, { id: 'GTIN', valor: '7798123456789' }] }, { userProducts: true });
  assert.ok(!conGtin.attributes.some(a => a.id === 'EMPTY_GTIN_REASON'));
});

test('armarItem: garantía', () => {
  assert.equal(armarItem(base, { userProducts: true }).sale_terms, undefined);
  const sin = armarItem({ ...base, garantia: 'Sin garantía', garantiaTiempo: '30 días' }, { userProducts: true });
  assert.deepEqual(sin.sale_terms, [{ id: 'WARRANTY_TYPE', value_name: 'Sin garantía' }]);
  const con = armarItem({ ...base, garantia: 'Garantía del vendedor', garantiaTiempo: '30 días' }, { userProducts: true });
  assert.equal(con.sale_terms.length, 2);
});

test('faltantes: detecta lo obligatorio vacío', () => {
  assert.deepEqual(faltantes(base), []);
  const f = faltantes({ ...base, precio: 0, fotos: [], atributos: [{ id: 'MODEL', nombre: 'Modelo', requerido: true, valor: '' }] });
  assert.deepEqual(f, ['el precio', 'al menos una foto', 'Modelo']);
});

test('precioDeReferencia: mediana redondeada, ignora basura, pide al menos 3', () => {
  assert.equal(precioDeReferencia([{ price: 10 }, { price: 20 }]), null);
  const r = precioDeReferencia([{ price: 1 }, { price: 40000 }, { price: 42000 }, { price: 45000 }, { price: 900000 }, { price: null }]);
  assert.equal(r.sugerido, 42000);
  assert.equal(r.muestras, 5);
});

test('redondearPrecio', () => {
  assert.equal(redondearPrecio(12345), 12300);
  assert.equal(redondearPrecio(87654), 88000);
  assert.equal(redondearPrecio(20), 100);
  assert.equal(redondearPrecio(-5), 0);
});

test('erroresML: errores antes que avisos, con código', () => {
  const r = erroresML({ message: 'Validation error', cause: [
    { type: 'warning', code: 'item.title.length', message: 'Title too long' },
    { type: 'error', code: 'item.price.invalid', message: 'Price is invalid' }
  ] });
  assert.deepEqual(r, ['Price is invalid [item.price.invalid]', '(aviso) Title too long [item.title.length]']);
  assert.deepEqual(erroresML({ message: 'forbidden' }), ['forbidden']);
});

test('gtinValido: verifica el dígito de control', () => {
  assert.ok(gtinValido('7790895000997'));        // EAN-13 real (Coca-Cola 2,25 L Argentina)
  assert.ok(gtinValido('036000291452'));         // UPC-A del ejemplo de GS1
  assert.ok(gtinValido('96385074'));             // EAN-8 de ejemplo
  assert.ok(gtinValido('779 0895 000997'));      // con espacios, como se lee en la etiqueta
  assert.ok(!gtinValido('7790895000998'));       // un dígito mal leído
  assert.ok(!gtinValido('12345'));
  assert.ok(!gtinValido(''));
});

test('aplicarGtin: solo códigos válidos, nunca inventados', () => {
  const attrs = [{ id: 'BRAND', valor: 'X' }, { id: 'GTIN', valor: '' }];
  assert.equal(aplicarGtin(attrs, '7790895000997')[1].valor, '7790895000997');
  assert.equal(aplicarGtin(attrs, '7790895000998')[1].valor, '');
  const inventado = [{ id: 'GTIN', valor: '1234567890123' }];
  assert.equal(aplicarGtin(inventado, '')[0].valor, '');
  const bueno = [{ id: 'GTIN', valor: '036000291452' }];
  assert.equal(aplicarGtin(bueno, '')[0].valor, '036000291452');
  assert.deepEqual(aplicarGtin(attrs, '')[0], { id: 'BRAND', valor: 'X' });
});

test('separarCausas: los avisos no bloquean, los errores sí', () => {
  // La respuesta real del 20/10/2026 para un vajillero: 400 con solo avisos de envío.
  const soloAvisos = { message: 'Validation error', error: 'validation_error', status: 400, cause: [
    { type: 'warning', code: 'shipping.lost_me1_by_user', message: 'User has not mode me1' },
    { type: 'warning', code: 'shipping.lost_me2_by_catalog', message: 'Catalog has not mode me2' }
  ] };
  const r = separarCausas(soloAvisos);
  assert.deepEqual(r.errores, []);
  assert.equal(r.avisos.length, 2);
  assert.match(r.avisos[1], /Mercado Envíos/);
  const conError = separarCausas({ cause: [...soloAvisos.cause, { type: 'error', code: 'item.price.invalid', message: 'Price is invalid' }] });
  assert.deepEqual(conError.errores, ['Price is invalid [item.price.invalid]']);
  assert.deepEqual(separarCausas({ message: 'body.invalid_field_types', cause: [] }).errores, ['body.invalid_field_types']);
});

test('separarCausas: el aviso de ME1 con Mercado Envíos 2 elegido no dice que el envío queda a acordar', () => {
  // Validado contra ML real (09/11/2026): cochecito y bicicleta con me2 validan y traen igual lost_me1_by_user.
  const me1 = { type: 'warning', code: 'shipping.lost_me1_by_user', message: 'User has not mode me1' };
  const conMe2 = separarCausas({ cause: [me1] }, { envio: 'me2' });
  assert.equal(conMe2.avisos.length, 1);
  assert.match(conMe2.avisos[0], /No afecta al envío por Mercado Envíos 2/);
  assert.doesNotMatch(conMe2.avisos[0], /a acordar/);
  // Con retiro (o sin dato) sigue el aviso de siempre.
  assert.match(separarCausas({ cause: [me1] }, { envio: 'retiro' }).avisos[0], /a acordar con el comprador/);
  assert.match(separarCausas({ cause: [me1] }).avisos[0], /a acordar con el comprador/);
});

test('separarCausas: si se perdió ME2 (heladera), un solo aviso claro y sin el de ME1', () => {
  const r = separarCausas({ cause: [
    { type: 'warning', code: 'shipping.lost_me1_by_user', message: 'User has not mode me1' },
    { type: 'warning', code: 'shipping.lost_me2_by_intersected_logistics', message: 'Item lost me2 by intersected logistics' }
  ] }, { envio: 'me2' });
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0], /Mercado Envíos no puede llevar este producto/);
  assert.match(r.avisos[0], /a acordar con el comprador/);
  assert.match(r.avisos[0], /Revisá el paquete o ofrecé retiro/);
  assert.doesNotMatch(r.avisos[0], /intersected|\[shipping/);
});

test('envío gratis: la app nunca lo activa sola y el aviso de costo mayor que la venta se entiende', () => {
  const aviso = { type: 'warning', code: 'shipping.free_shipping.cost_exceeded', message: 'Free shipping costs exceeds sale' };
  const r = separarCausas({ cause: [aviso] }, { envio: 'me2' });
  assert.deepEqual(r.errores, []);
  assert.match(r.avisos[0], /costo del envío gratis supera lo que cobrás/);
  assert.match(r.avisos[0], /Subí el precio o ofrecé retiro/);
  assert.doesNotMatch(r.avisos[0], /exceeds|\[shipping/);
  // ni con precio alto ni con paquete: free_shipping solo es true si Nico lo pide en la revisión
  const paquete = { pesoG: '1500', largoCm: '40', anchoCm: '30', altoCm: '15' };
  for (const userProducts of [true, false]) {
    for (const envio of ['retiro', 'me2']) {
      const it = armarItem({ ...base, precio: 900000, envio, paquete }, { userProducts });
      assert.ok(!it.shipping || it.shipping.free_shipping !== true, `${envio}/${userProducts}`);
    }
  }
  assert.equal(armarItem({ ...base, envio: 'me2', envioGratis: true, paquete }, { userProducts: true }).shipping.free_shipping, true);
});

test('armarItem: solo retiro en persona', () => {
  assert.equal(armarItem(base, { userProducts: true }).shipping, undefined);
  assert.deepEqual(armarItem({ ...base, envio: 'retiro' }, { userProducts: true }).shipping,
    { mode: 'not_specified', local_pick_up: true, free_shipping: false });
});

test('resumenRegistro: lo editado gana sobre la propuesta de la IA', () => {
  const reg = { id: 'abc12345', creado: 'c', actualizado: 'a', estado: 'publicada', thumb: 'data:x',
    analisis: { propuesta: { titulo: 'De la IA', precio: 100 } },
    publicacion: { titulo: 'Editado', precio: '250' }, ml: { id: 'MLA1', permalink: 'https://x' } };
  assert.deepEqual(resumenRegistro(reg), { id: 'abc12345', creado: 'c', actualizado: 'a', titulo: 'Editado',
    precio: 250, estado: 'publicada', thumb: 'data:x', permalink: 'https://x', mlId: 'MLA1' });
  const recien = resumenRegistro({ id: 'x', analisis: { propuesta: { titulo: 'De la IA', precio: 100 } } });
  assert.equal(recien.titulo, 'De la IA');
  assert.equal(recien.estado, 'borrador');
});

test('resumenRegistro: con una sola fila de talle o color, el historial muestra su precio si lo tiene', () => {
  const precio = (talles, general = 15000) => resumenRegistro({ id: 'a', publicacion: { precio: general, talles } }).precio;
  assert.equal(precio([{ color: 'Rojo', precio: 1500 }]), 1500);
  assert.equal(precio([{ color: 'Rojo', precio: 1500 }], 0), 1500, 'aunque no haya precio general');
  for (const talles of [[{ color: 'Rojo' }], [{ color: 'Rojo', precio: 1500 }, { color: 'Azul' }], [], undefined]) assert.equal(precio(talles), 15000);
});

test('actualizarIndice: arriba de todo, sin duplicados y con tope', () => {
  const idx = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(actualizarIndice(idx, { id: 'b', t: 1 }).map(r => r.id), ['b', 'a', 'c']);
  assert.deepEqual(actualizarIndice(idx, { id: 'd' }, 3).map(r => r.id), ['d', 'a', 'b']);
});

test('aplicarDefaults: Modelo NA, IVA Exento, impuesto interno 0 % y GTIN sin asterisco', () => {
  const attrs = [
    { id: 'MODEL', nombre: 'Modelo', requerido: true, opciones: [], valor: '' },
    { id: 'VALUE_ADDED_TAX', nombre: 'IVA', requerido: true, valor: '',
      opciones: ['Exento', '0 %', '10.5 %', '21 %', '27 %'].map((nombre, i) => ({ id: String(i), nombre })) },
    { id: 'IMPORT_DUTY', nombre: 'Impuesto interno', requerido: true, valor: '',
      opciones: ['0 %', '5 %'].map((nombre, i) => ({ id: String(i), nombre })) },
    { id: 'GTIN', nombre: 'Código universal de producto', requerido: true, opciones: [], valor: '' },
    { id: 'BRAND', nombre: 'Marca', requerido: true, opciones: [], valor: '' }
  ];
  const r = Object.fromEntries(aplicarDefaults(attrs).map(a => [a.id, a]));
  assert.equal(r.MODEL.valor, 'NA');
  assert.equal(r.VALUE_ADDED_TAX.valor, 'Exento');
  assert.equal(r.IMPORT_DUTY.valor, '0 %');
  assert.equal(r.GTIN.requerido, false);
  assert.equal(r.BRAND.valor, '');
  // Lo que ya vino completo no se pisa.
  assert.equal(aplicarDefaults([{ ...attrs[0], valor: 'KR504' }])[0].valor, 'KR504');
  // Con el GTIN vacío no frena: faltantes no lo cuenta.
  assert.deepEqual(faltantes({ ...base, atributos: aplicarDefaults(attrs).filter(a => a.id !== 'BRAND') }), []);
});

test('estadoPublicacion: una usada vendida queda closed o paused sin stock', () => {
  assert.equal(estadoPublicacion({ status: 'active', sold_quantity: 0 }), 'activa');
  assert.equal(estadoPublicacion({ status: 'active', sub_status: ['under_review'] }), 'en_revision');
  assert.equal(estadoPublicacion({ status: 'paused', sold_quantity: 0 }), 'pausada');
  assert.equal(estadoPublicacion({ status: 'paused', sold_quantity: 1, sub_status: ['out_of_stock'] }), 'vendida');
  assert.equal(estadoPublicacion({ status: 'closed', sold_quantity: 1 }), 'vendida');
  assert.equal(estadoPublicacion({ status: 'closed', sold_quantity: 0 }), 'finalizada');
  assert.equal(estadoPublicacion(null), 'desconocido');
});

test('armarSeguimiento: cuenta preguntas por ítem y tolera visitas faltantes', () => {
  const items = [{ id: 'MLA1', status: 'active', sold_quantity: 0, available_quantity: 1, price: 1500 },
                 { id: 'MLA2', status: 'closed', sold_quantity: 1, available_quantity: 0, price: 800 }];
  const s = armarSeguimiento(items, { MLA1: 23 }, [{ item_id: 'MLA1' }, { item_id: 'MLA1' }, { item_id: 'MLA9' }]);
  assert.deepEqual(s.MLA1, { estado: 'activa', vendidas: 0, disponibles: 1, precio: 1500, visitas: 23, preguntas: 2 });
  assert.deepEqual(s.MLA2, { estado: 'vendida', vendidas: 1, disponibles: 0, precio: 800, visitas: null, preguntas: 0 });
  assert.deepEqual(armarSeguimiento([]), {});
});

test('cambioPublicacion: arma el PUT y rechaza lo que no entiende', () => {
  assert.deepEqual(cambioPublicacion('precio', '85000.4'), { price: 85000 });
  assert.deepEqual(cambioPublicacion('pausar'), { status: 'paused' });
  assert.deepEqual(cambioPublicacion('reactivar'), { status: 'active' });
  assert.deepEqual(cambioPublicacion('vendida'), { status: 'closed' });
  assert.throws(() => cambioPublicacion('precio', 0), /mayor a cero/);
  assert.throws(() => cambioPublicacion('borrar'), /desconocida/);
});

test('validarRespuesta: texto plano, sin links ni teléfonos, hasta 2000', () => {
  assert.equal(validarRespuesta('  Hola!   Mide 180 cm.\n\n\n\nRetiro por Caseros. '), 'Hola! Mide 180 cm.\n\nRetiro por Caseros.');
  assert.throws(() => validarRespuesta(''), /Escribí/);
  assert.throws(() => validarRespuesta('Mirá www.ejemplo.com'), /links/);
  assert.throws(() => validarRespuesta('Llamame al 11 4567 8901'), /links/);
  assert.equal(validarRespuesta('Mide 180 x 90 cm y pesa 25 kg').length, 29);
  assert.equal(validarRespuesta('a'.repeat(3000)).length, 2000);
});

test('elegirParecidos: los más cercanos al sugerido, con link y precio', () => {
  const res = [{ title: 'A', price: 100, permalink: 'a' }, { title: 'B', price: 900, permalink: 'b' }, { title: 'C', price: 500, permalink: 'c' },
               { title: 'sin link', price: 500 }, { title: 'D', price: 0, permalink: 'd' }, { title: 'E', price: 520, permalink: 'e', thumbnail: 't' }];
  const p = elegirParecidos(res, 500, 3);
  assert.deepEqual(p.map(x => x.titulo), ['C', 'E', 'A']);
  assert.deepEqual(p[1], { titulo: 'E', precio: 520, permalink: 'e', thumb: 't' });
  assert.deepEqual(elegirParecidos(undefined, 500), []);
});

/* Forma documentada de GET /sites/MLA/listing_prices (no se pudo bajar una real: da 403 sin token). */
const LISTING_PRICES = [
  { currency_id: 'ARS', listing_type_id: 'gold_special', listing_type_name: 'Clásica', sale_fee_amount: 5850, sale_fee_details: { percentage_fee: 13, fixed_fee: 0, gross_amount: 5850 } },
  { currency_id: 'ARS', listing_type_id: 'gold_pro', listing_type_name: 'Premium', sale_fee_amount: 8100, sale_fee_details: { percentage_fee: 18, fixed_fee: 0, gross_amount: 8100 } },
  { currency_id: 'ARS', listing_type_id: 'free', listing_type_name: 'Gratuita', sale_fee_amount: 0 },
  { basura: true }
];

test('leerComisiones: un elemento por tipo, con porcentaje y fijo; ignora lo que no es comisión', () => {
  const c = leerComisiones(LISTING_PRICES);
  assert.deepEqual(c.map(x => x.id), ['gold_special', 'gold_pro', 'free']);
  assert.deepEqual(c[0], { id: 'gold_special', nombre: 'Clásica', comision: 5850, pct: 13, fijo: 0 });
  assert.equal(c[2].pct, null);
  assert.deepEqual(leerComisiones(null), []);
  assert.deepEqual(leerComisiones({ message: 'error' }), []);
});

test('leerComisiones: null, "" o ausente es "no informado", nunca 0 (ni comisión, ni porcentaje, ni fijo)', () => {
  const t = (extra) => leerComisiones([{ listing_type_id: 'gold_special', ...extra }]);
  assert.deepEqual(t({ sale_fee_amount: null }), []);                    // sin comisión informada → el tipo no cuenta
  assert.deepEqual(t({ sale_fee_amount: '' }), []);
  assert.deepEqual(t({ sale_fee_amount: '   ' }), []);
  assert.deepEqual(t({}), []);
  assert.deepEqual(t({ sale_fee_amount: 'abc' }), []);
  assert.deepEqual(t({ sale_fee_amount: -5 }), []);
  assert.deepEqual(t({ sale_fee_amount: NaN }), []);
  const sinDetalle = t({ sale_fee_amount: 5850, sale_fee_details: { percentage_fee: null, fixed_fee: '' } });
  assert.equal(sinDetalle[0].comision, 5850);
  assert.equal(sinDetalle[0].pct, null);                                 // antes: 0 → "Comisión que informa MercadoLibre (0 %)"
  assert.equal(sinDetalle[0].fijo, null);
  assert.equal(t({ sale_fee_amount: 5850 })[0].pct, null);
  // un cero que MercadoLibre sí informó es un cero válido (publicación gratuita)
  const gratis = t({ sale_fee_amount: 0, sale_fee_details: { percentage_fee: 0, fixed_fee: 0 } });
  assert.deepEqual([gratis[0].comision, gratis[0].pct, gratis[0].fijo], [0, 0, 0]);
  assert.equal(t({ sale_fee_amount: '5850.5', sale_fee_details: { percentage_fee: '13' } })[0].pct, 13);
});



/* Las copias del front (el bloque `>>> compartido` de app.js) se cargan tal cual y corren los mismos casos. */
const fuenteApp = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const bloqueCompartido = /\/\* >>> compartido([\s\S]*?)\/\* <<< compartido \*\//.exec(fuenteApp)?.[1];
assert.ok(bloqueCompartido, 'app.js no tiene el bloque ">>> compartido"');
const NOMBRES_COMPARTIDOS = ['calcularGanancia', 'precioDeEquilibrio', 'aCentimetros', 'aGramos', 'cambiarDeRegistro', 'resolverComision', 'parsearNumero', 'parsearMonto', 'validarPaquete', 'unaALaVez', 'colaPorPerder', 'colaParaGuardar', 'colaRestaurada', 'gtinValidoApp', 'gtinDeLectura', 'acumularLectura', 'textoEnvio', 'avisoEnvioGratis', 'formatosDeEscaner', 'idsDeAlcance', 'aplicarEnCadaItem', 'textoResultado', 'conAvisoFijo', 'loQueSale', 'textoConfirmar', 'textoListo', 'textoFalloPublicar'];
const front = new Function(`${bloqueCompartido.slice(bloqueCompartido.indexOf('*/') + 2)}\nreturn { ${NOMBRES_COMPARTIDOS.join(', ')} };`)();
const IMPLEMENTACIONES = {
  worker: { calcularGanancia, precioDeEquilibrio, aCentimetros, aGramos, parsearNumero, parsearMonto, validarPaquete },
  front
};
const enAmbas = (nombre, fn) => test(nombre, () => { for (const [donde, impl] of Object.entries(IMPLEMENTACIONES)) { try { fn(impl); } catch (e) { e.message = `[${donde}] ${e.message}`; throw e; } } });

enAmbas('calcularGanancia: precio − comisión − envío − costo, con margen sobre el precio (worker y front)', ({ calcularGanancia }) => {
  const g = calcularGanancia({ precio: 45000, comision: 5850, envio: 0, costo: 20000 });
  assert.equal(g.neto, 39150);
  assert.equal(g.ganancia, 19150);
  assert.equal(g.margen, 42.6);
  assert.equal(g.comisionPct, 13);
  const conEnvio = calcularGanancia({ precio: 45000, comision: 5850, envio: 4000, costo: 20000 });
  assert.equal(conEnvio.ganancia, 15150);
  assert.equal(calcularGanancia({ precio: 45000, comision: 5850, costo: 60000 }).ganancia, -20850);
  assert.equal(calcularGanancia({ precio: 0 }), null);
  assert.equal(calcularGanancia({ precio: 1000, comision: 5000 }).comision, 1000);   // la comisión no pasa del precio
  assert.equal(calcularGanancia({ precio: '1000', comision: 'x', envio: -5, costo: null }).ganancia, 1000);
});

enAmbas('precioDeEquilibrio: caso exacto, caso que antes quedaba abajo y bordes (worker y front)', ({ precioDeEquilibrio, calcularGanancia }) => {
  assert.equal(precioDeEquilibrio({ costo: 20000, envio: 4000, pct: 13, fijo: 0 }), 27600);   // 24000 / 0,87 = 27586 → arriba
  // El caso de la revisión: 10.040 con 13 % necesita 11.540; redondeando al más cercano daba 11.500 y perdía $35.
  const eq = precioDeEquilibrio({ costo: 10040, envio: 0, pct: 13, fijo: 0 });
  assert.equal(eq, 11600);
  assert.ok(calcularGanancia({ precio: eq, comision: eq * 0.13, envio: 0, costo: 10040 }).ganancia >= 0);
  assert.equal(precioDeEquilibrio({ costo: 8700, pct: 13 }), 10000);   // 8700 / 0,87 = 10000 exacto: no sube un escalón de más
  assert.equal(precioDeEquilibrio({ costo: 0 }), 0);
  assert.equal(precioDeEquilibrio({ costo: 100, pct: 100 }), 0);
});

enAmbas('precioDeEquilibrio: barrido, en ningún caso la ganancia es negativa ni sobra más de un escalón (worker y front)', ({ precioDeEquilibrio, calcularGanancia }) => {
  let casos = 0;
  for (const pct of [0, 5, 13, 18, 22.5, 27.5, 35]) {
    for (const fijo of [0, 50, 1000]) {
      for (const envio of [0, 500, 4000]) {
        for (let costo = 1; costo <= 400000; costo = Math.ceil(costo * 1.037) + 3) {
          const eq = precioDeEquilibrio({ costo, envio, pct, fijo });
          const g = calcularGanancia({ precio: eq, comision: eq * pct / 100 + fijo, envio, costo });
          assert.ok(g.ganancia >= -0.005, `pierde ${g.ganancia} con costo ${costo}, envío ${envio}, ${pct} % + ${fijo}: equilibrio ${eq}`);
          const exacto = (costo + envio + fijo) / (1 - pct / 100);
          const paso = exacto >= 50000 ? 1000 : 100;
          assert.ok(eq - exacto < paso + 1e-6, `sobra más de un escalón: ${eq} vs ${exacto}`);
          casos++;
        }
      }
    }
  }
  assert.ok(casos > 1500, `pocos casos: ${casos}`);
});

await testA('cambiarDeRegistro (front): guarda lo pendiente ANTES de abrir el siguiente y no cambia si no pudo guardar', async () => {
  const { cambiarDeRegistro } = front;
  const armar = ({ pendiente, guardaBien = true }) => {
    const pasos = [];
    return { pasos, args: {
      hayPendiente: () => pendiente,
      cancelarAutoguardado: () => pasos.push('cancelar'),
      guardar: async () => { pasos.push('guardar'); return guardaBien; },
      limpiar: () => pasos.push('limpiar'),
      abrir: async () => { pasos.push('abrir'); return true; }
    } };
  };
  // editar el título y tocar "Siguiente de la cola": el autoguardado se corta, se guarda y recién ahí se abre
  const a = armar({ pendiente: true });
  assert.equal(await cambiarDeRegistro(a.args), true);
  assert.deepEqual(a.pasos, ['cancelar', 'guardar', 'limpiar', 'abrir']);
  // sin nada pendiente no hay guardado de más
  const b = armar({ pendiente: false });
  assert.equal(await cambiarDeRegistro(b.args), true);
  assert.deepEqual(b.pasos, ['cancelar', 'limpiar', 'abrir']);
  // si no se pudo guardar NO se abre el otro (la edición sigue en pantalla) ni se limpia el estado del viejo
  const c = armar({ pendiente: true, guardaBien: false });
  assert.equal(await cambiarDeRegistro(c.args), false);
  assert.deepEqual(c.pasos, ['cancelar', 'guardar']);
});

test('resolverComision (front): nunca asume $0; sin dato o sin ese tipo pide cargarla a mano', () => {
  const { resolverComision } = front;
  const tipos = [{ id: 'gold_special', nombre: 'Clásica', comision: 5850, pct: 13, fijo: 0 },
                 { id: 'free', nombre: 'Gratuita', comision: 0, pct: null, fijo: null }];
  const base = { tipos, disponible: true, precio: 45000, precioConsultado: 45000, manualPct: '' };
  // exacta para el precio consultado
  assert.deepEqual(resolverComision({ ...base, tipoId: 'gold_special' }), { fuente: 'ml', monto: 5850, pct: 13, fijo: 0 });
  // otro precio: por porcentaje + fijo
  assert.equal(resolverComision({ ...base, tipoId: 'gold_special', precio: 30000 }).monto, 3900);
  // un tipo sin porcentaje informado y otro precio: no se inventa, se espera la consulta
  assert.deepEqual(resolverComision({ ...base, tipoId: 'free', precio: 30000 }), { fuente: 'ninguna', motivo: 'actualizando' });
  // la gratuita informada por MercadoLibre con el precio consultado sí es $0 con fuente
  assert.deepEqual(resolverComision({ ...base, tipoId: 'free' }), { fuente: 'ml', monto: 0, pct: null, fijo: null });
  // MercadoLibre contestó pero no devolvió Premium: no hay dato, NO es 0
  assert.deepEqual(resolverComision({ ...base, tipoId: 'gold_pro' }), { fuente: 'ninguna', motivo: 'sin-tipo' });
  // ...y con un % a mano sí se calcula, marcado como manual
  assert.deepEqual(resolverComision({ ...base, tipoId: 'gold_pro', manualPct: '18' }), { fuente: 'manual', monto: 8100, pct: 18, fijo: 0 });
  assert.equal(resolverComision({ ...base, tipoId: 'gold_pro', manualPct: '17,5' }).pct, 17.5);
  assert.equal(resolverComision({ ...base, tipoId: 'gold_pro', manualPct: 'x' }).fuente, 'ninguna');
  assert.equal(resolverComision({ ...base, tipoId: 'gold_pro', manualPct: '100' }).fuente, 'ninguna');
  // MercadoLibre no contestó
  assert.deepEqual(resolverComision({ ...base, disponible: false, tipos: [], tipoId: 'gold_special' }), { fuente: 'ninguna', motivo: 'sin-dato' });
  assert.equal(resolverComision({ ...base, disponible: false, tipos: [], tipoId: 'gold_special', manualPct: '13' }).monto, 5850);
  // todavía no se consultó
  assert.deepEqual(resolverComision({ ...base, disponible: null, tipos: [], tipoId: 'gold_special' }), { fuente: 'ninguna', motivo: 'actualizando' });
});

await testA('unaALaVez (front): el doble toque corre una sola vez y un error suelta el candado', async () => {
  const { unaALaVez } = front;
  let corridas = 0;
  let soltar;
  const espera = new Promise(r => { soltar = r; });
  const sumar = unaALaVez(async () => { corridas++; await espera; return 'sumado'; });
  // dos toques "al mismo tiempo" (antes: 6 → 8 productos, doble gasto de Claude)
  const [a, b, c] = [sumar(), sumar(), sumar()];
  soltar();
  assert.deepEqual(await Promise.all([a, b, c]), ['sumado', undefined, undefined]);
  assert.equal(corridas, 1);
  // terminada la primera, el siguiente toque sí corre
  assert.equal(await sumar(), 'sumado');
  assert.equal(corridas, 2);
  // si falla, el candado se suelta (no queda el botón muerto)
  let intentos = 0;
  const fallida = unaALaVez(async () => { intentos++; if (intentos === 1) throw new Error('boom'); return 'ok'; });
  await assert.rejects(fallida(), /boom/);
  assert.equal(await fallida(), 'ok');
  // y los argumentos pasan
  assert.equal(await unaALaVez(async (x, y) => x + y)(2, 3), 5);
});

test('colaPorPerder (front): cuenta lo que no quedó guardado como borrador', () => {
  const { colaPorPerder } = front;
  const c = estado => ({ estado });
  assert.equal(colaPorPerder([]), 0);
  assert.equal(colaPorPerder(undefined), 0);
  assert.equal(colaPorPerder([c('lista'), c('lista')]), 0);                           // lo armado ya está en el historial
  assert.equal(colaPorPerder([c('pendiente'), c('armando'), c('error'), c('lista')]), 3);   // con 4 pendientes, recargar los perdía sin avisar
});

enAmbas('parsearNumero: es-AR (coma decimal, punto de miles) y rechazo de lo ambiguo (worker y front)', ({ parsearNumero }) => {
  const casos = { '1.500': 1500, '1,5': 1.5, '1.250,50': 1250.5, '99,90': 99.9, '1500': 1500, '1.5': 1.5, '1234.56': 1234.56,
    '12.500': 12500, '1.234.567,8': 1234567.8, '0,5': 0.5, '-500': -500, ' 250 ': 250, 12.5: 12.5 };
  for (const [entrada, esperado] of Object.entries(casos)) assert.equal(parsearNumero(entrada), esperado, `"${entrada}"`);
  assert.equal(parsearNumero(15), 15);
  for (const malo of ['1e9', '0x10', 'abc', '', ' ', '1.2.3', '1,2,3', '1.2,3.4', '12,', ',5', '+5', '1 500', '١٢', '--5', '1_000', null, undefined, '99.999.999.999e3'])
    assert.ok(Number.isNaN(parsearNumero(malo)), `debería ser NaN: ${JSON.stringify(malo)}`);
});

enAmbas('parsearMonto: decimales es-AR bien leídos; negativo, ilegible o enorme = error y 0 (worker y front)', ({ parsearMonto }) => {
  assert.deepEqual(parsearMonto('99,90'), { valor: 99.9, error: '' });          // antes: 9.990
  assert.deepEqual(parsearMonto('1.250,50'), { valor: 1250.5, error: '' });     // antes: 125.050
  assert.deepEqual(parsearMonto('12.500'), { valor: 12500, error: '' });
  assert.deepEqual(parsearMonto(''), { valor: 0, error: '' });
  assert.deepEqual(parsearMonto('   '), { valor: 0, error: '' });
  for (const malo of ['-500', '1e9', '0x10', 'mil', '1.2.3', '99999999999']) {
    const r = parsearMonto(malo);
    assert.equal(r.valor, 0, malo);
    assert.ok(r.error.length > 5, `sin mensaje para ${malo}`);
  }
  assert.match(parsearMonto('-500').error, /negativo/);                         // antes: quedaba en 500
});

enAmbas('validarPaquete: peso en g enteros, medidas en cm, rango razonable y mensajes claros (worker y front)', ({ validarPaquete }) => {
  const ok = validarPaquete({ pesoG: '1.500', largoCm: '40', anchoCm: '30,4', altoCm: 15 });
  assert.deepEqual(ok, { ok: true, valores: { pesoG: 1500, largoCm: 40, anchoCm: 30, altoCm: 15 }, errores: [] });   // '1.500' era 2 g
  const base = { pesoG: '1500', largoCm: '40', anchoCm: '30', altoCm: '15' };
  const mal = (cambio, patron) => {
    const r = validarPaquete({ ...base, ...cambio });
    assert.equal(r.ok, false, JSON.stringify(cambio));
    assert.equal(r.valores, null);
    assert.match(r.errores.join(' '), patron, JSON.stringify(cambio));
  };
  mal({ pesoG: '1,5' }, /sin decimales/);                  // antes: 2 g
  mal({ pesoG: '99.999.999.999' }, /entre 1 g y 100\.000 g/);
  mal({ pesoG: '1e9' }, /no es un número/);
  mal({ pesoG: '0x10' }, /no es un número/);
  mal({ pesoG: '0' }, /entre 1 g/);
  mal({ pesoG: '-5' }, /entre 1 g/);
  mal({ pesoG: '100001' }, /entre 1 g/);
  assert.equal(validarPaquete({ ...base, pesoG: '100000' }).ok, true);
  mal({ largoCm: '301' }, /El largo tiene que estar entre 1 y 300 cm/);
  mal({ anchoCm: '0,2' }, /El ancho tiene que estar entre 1/);
  mal({ altoCm: 'alto' }, /El alto no es un número/);
  mal({ altoCm: '' }, /Falta el alto/);
  assert.equal(validarPaquete({ ...base, largoCm: '300' }).ok, true);
  assert.equal(validarPaquete({ ...base, largoCm: '0,5' }).valores.largoCm, 1);
  assert.deepEqual(validarPaquete(undefined).errores, ['Cargá el peso y las medidas del paquete.']);
  assert.deepEqual(validarPaquete({ pesoG: '', largoCm: '', anchoCm: '', altoCm: '' }).errores, ['Cargá el peso y las medidas del paquete.']);
});

test('armarItem y faltantes: un paquete fuera de rango nunca llega a /items/validate (me2 ni cuenta)', () => {
  const malos = [{ pesoG: '99.999.999.999' }, { pesoG: '1e9' }, { pesoG: '0x10' }, { pesoG: '1,5' }, { largoCm: '9999' }];
  for (const cambio of malos) {
    const p = { titulo: 'Taladro', categoria: 'MLA5232', precio: 45000, condicion: 'usado', fotos: ['p1'], atributos: [], paquete: { pesoG: '1500', largoCm: '40', anchoCm: '30', altoCm: '15', ...cambio } };
    for (const envio of ['me2', '']) {
      assert.match(faltantes({ ...p, envio }).join(' '), /el paquete de envío/, `${envio}:${JSON.stringify(cambio)}`);
      const item = armarItem({ ...p, envio }, { userProducts: true });
      assert.ok(!item.attributes.some(a => a.id.startsWith('SELLER_PACKAGE')), 'no debe mandar un paquete inválido');
      assert.equal(item.shipping?.dimensions, undefined);
    }
    assert.deepEqual(faltantes({ ...p, envio: 'retiro' }), []);
  }
});

const PAQ = { pesoG: '1500', largoCm: '40', anchoCm: '30,4', altoCm: 15 };
const BASE = { titulo: 'Taladro', categoria: 'MLA5232', precio: 45000, condicion: 'usado', fotos: ['p1'], atributos: [] };

test('leerPaquete: los cuatro valores o nada', () => {
  assert.deepEqual(leerPaquete(PAQ), { pesoG: 1500, largoCm: 40, anchoCm: 30, altoCm: 15 });
  assert.equal(leerPaquete({ ...PAQ, altoCm: '' }), null);
  assert.equal(leerPaquete({ ...PAQ, pesoG: 0 }), null);
  assert.equal(leerPaquete({ ...PAQ, largoCm: 'abc' }), null);
  assert.equal(leerPaquete(undefined), null);
});

test('paqueteParaML: atributos SELLER_PACKAGE_* con User Products, shipping.dimensions sin ellos', () => {
  const up = paqueteParaML(PAQ, { userProducts: true });
  assert.deepEqual(up.atributos.map(a => `${a.id}=${a.value_name}`),
    ['SELLER_PACKAGE_WEIGHT=1500 g', 'SELLER_PACKAGE_LENGTH=40 cm', 'SELLER_PACKAGE_WIDTH=30 cm', 'SELLER_PACKAGE_HEIGHT=15 cm']);
  assert.equal(up.dimensions, undefined);
  assert.deepEqual(paqueteParaML(PAQ, { userProducts: false }), { dimensions: '15x30x40,1500' });
  assert.equal(paqueteParaML({}, { userProducts: true }), null);
});

enAmbas('aCentimetros y aGramos: convierten lo que escribió la IA o Nico (worker y front)', ({ aCentimetros, aGramos }) => {
  assert.equal(aCentimetros('45 cm'), 45);
  assert.equal(aCentimetros('1,2 m'), 120);
  assert.equal(aCentimetros('800 mm'), 80);
  assert.equal(aCentimetros('20'), 20);
  assert.equal(aCentimetros('10 in'), 25);
  assert.equal(aCentimetros('grande'), null);
  assert.equal(aCentimetros('0 cm'), null);
  assert.equal(aGramos('800 g'), 800);
  assert.equal(aGramos('1,5 kg'), 1500);
  assert.equal(aGramos('2 lb'), 907);
  assert.equal(aGramos('500'), 500);
  assert.equal(aGramos('pesado'), null);
  assert.equal(aCentimetros('1.200 mm'), 120);   // el punto es de miles (antes se leía como 1,2 mm)
  assert.equal(aGramos('1.500 g'), 1500);
  assert.equal(aCentimetros('1e9'), null);
  assert.equal(aGramos('0x10'), null);
});

test('armarItem: Mercado Envíos (me2) lleva peso y medidas, gratis y retiro', () => {
  const conUP = armarItem({ ...BASE, envio: 'me2', paquete: PAQ, envioGratis: true, retiroTambien: true }, { userProducts: true });
  assert.deepEqual(conUP.shipping, { mode: 'me2', local_pick_up: true, free_shipping: true });
  assert.ok(conUP.attributes.some(a => a.id === 'SELLER_PACKAGE_WEIGHT' && a.value_name === '1500 g'));
  const sinUP = armarItem({ ...BASE, envio: 'me2', paquete: PAQ }, { userProducts: false });
  assert.deepEqual(sinUP.shipping, { mode: 'me2', local_pick_up: false, free_shipping: false, dimensions: '15x30x40,1500' });
  assert.ok(!sinUP.attributes.some(a => a.id.startsWith('SELLER_PACKAGE')));
});

test('armarItem: retiro no lleva paquete; la configuración de la cuenta solo suma medidas si están', () => {
  const retiro = armarItem({ ...BASE, envio: 'retiro', paquete: PAQ }, { userProducts: true });
  assert.deepEqual(retiro.shipping, { mode: 'not_specified', local_pick_up: true, free_shipping: false });
  assert.ok(!retiro.attributes.some(a => a.id.startsWith('SELLER_PACKAGE')));
  const cuenta = armarItem({ ...BASE, envio: '' }, { userProducts: true });
  assert.equal(cuenta.shipping, undefined);
  assert.equal(armarItem({ ...BASE, envio: '', paquete: PAQ }, { userProducts: false }).shipping.dimensions, '15x30x40,1500');
});

test('faltantes: con Mercado Envíos el paquete es obligatorio; con retiro o cuenta, no', () => {
  assert.deepEqual(faltantes({ ...BASE, envio: 'me2' }), ['el paquete de envío (Cargá el peso y las medidas del paquete.)']);
  assert.deepEqual(faltantes({ ...BASE, envio: 'me2', paquete: PAQ }), []);
  assert.deepEqual(faltantes({ ...BASE, envio: 'retiro' }), []);
  assert.deepEqual(faltantes({ ...BASE, envio: '' }), []);
});

test('textoEnvio y avisoEnvioGratis (front): el diálogo dice el envío y avisa si "Te queda" no lo descuenta', () => {
  const { textoEnvio, avisoEnvioGratis } = front;
  assert.equal(textoEnvio({ envio: 'retiro' }), 'solo retiro en persona');
  assert.equal(textoEnvio({ envio: 'me2', envioGratis: true, retiroTambien: true }), 'Mercado Envíos, envío gratis (lo pagás vos), y también retiro en persona');
  assert.equal(textoEnvio({ envio: 'me2' }), 'Mercado Envíos, el envío lo paga el comprador');
  assert.match(textoEnvio({ envio: '' }), /configurado tu cuenta/);
  assert.match(avisoEnvioGratis({ envio: 'me2', envioGratis: true, costoEnvio: 0 }), /NO lo descuenta/);
  assert.match(avisoEnvioGratis({ envio: 'me2', envioGratis: true, costoEnvio: '' }), /NO lo descuenta/);
  assert.equal(avisoEnvioGratis({ envio: 'me2', envioGratis: true, costoEnvio: 4000 }), '');   // con el costo cargado, "Te queda" ya lo descuenta
  assert.equal(avisoEnvioGratis({ envio: 'me2', envioGratis: false, costoEnvio: 0 }), '');
  assert.equal(avisoEnvioGratis({ envio: 'retiro', envioGratis: true, costoEnvio: 0 }), '');
});

await testA('huellaItem / estaValidado: la huella es estable y cambia con cualquier cambio de contenido', async () => {
  const kv = fakeKV();
  const a = { price: 45000, title: 'x', attributes: [{ id: 'A', value_name: '1' }], shipping: { mode: 'me2', local_pick_up: false } };
  const mismoEnOtroOrden = { shipping: { local_pick_up: false, mode: 'me2' }, attributes: [{ value_name: '1', id: 'A' }], title: 'x', price: 45000 };
  assert.equal(await huellaItem(a), await huellaItem(mismoEnOtroOrden));
  assert.match(await huellaItem(a), /^[0-9a-f]{64}$/);
  assert.equal(await estaValidado(kv, a), false);
  await marcarValidado(kv, a);
  assert.equal(await estaValidado(kv, a), true);
  assert.equal(await estaValidado(kv, mismoEnOtroOrden), true);
  for (const cambio of [{ price: 45001 }, { title: 'y' }, { shipping: { mode: 'me2', local_pick_up: true } }, { attributes: [] }])
    assert.equal(await estaValidado(kv, { ...a, ...cambio }), false, JSON.stringify(cambio));
  await gastarValidacion(kv, a);
  assert.equal(await estaValidado(kv, a), false);
  assert.ok([...kv.escrituras].every(e => e.ttl >= 60), 'la marca debe vencer (TTL de KV ≥ 60 s)');
});

/* El Worker de punta a punta con MercadoLibre simulado (ninguna llamada sale a la red). */
function fakeKV() {
  const datos = new Map();
  return { datos, escrituras: [],
    async get(k, tipo) { const v = datos.get(k); return v === undefined ? null : tipo === 'json' ? JSON.parse(v) : v; },
    async put(k, v, opts) { datos.set(k, v); this.escrituras.push({ k, ttl: opts?.expirationTtl }); },
    async delete(k) { datos.delete(k); },
    // Como el KV real: de a páginas, con cursor (acá de a 2, para que el recorrido se ejercite).
    async list({ prefix = '', cursor } = {}) { const todas = [...datos.keys()].filter(k => k.startsWith(prefix)).sort(); const desde = Number(cursor) || 0;
      return { keys: todas.slice(desde, desde + 2).map(name => ({ name })), list_complete: desde + 2 >= todas.length, cursor: String(desde + 2) }; } };
}

await testA('Worker: /api/publicar solo publica lo que pasó /api/revisar con ese mismo contenido', async () => {
  const { default: worker } = await import('./worker.js');
  const llamadas = [];
  let validador = () => ({ status: 200, cuerpo: {} });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    const responder = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return responder(200, { id: 1, nickname: 'prueba', tags: ['user_product_seller'] });
    if (ruta === '/items/validate') { const r = validador(JSON.parse(init.body)); return responder(r.status, r.cuerpo); }
    if (ruta === '/items') return responder(201, { id: 'MLA999000001', permalink: 'https://articulo.mercadolibre.com.ar/MLA-999000001', status: 'active' });
    if (ruta.endsWith('/description')) return responder(201, {});
    if (ruta === '/pictures/items/upload') return responder(201, { id: 'subida' });
    return responder(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 1, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo) => {
      const r = await worker.fetch(new Request(`https://w.test${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: r.status, ...(await r.json()) };
    };
    const pub = (extra = {}) => ({ titulo: 'Taladro percutor', categoria: 'MLA5232', precio: 45000, condicion: 'usado', cantidad: 1, tipoPublicacion: 'gold_special',
      envio: 'me2', paquete: { pesoG: '1500', largoCm: '40', anchoCm: '30', altoCm: '15' }, descripcion: 'Anda bien', atributos: [], ...extra });
    const cuerpo = (extra, fotos = [{ id: 'p1' }]) => ({ publicacion: pub(extra), fotos });
    const creados = () => llamadas.filter(l => l === 'POST /items').length;

    // 1) publicar SIN revisar: rechazado, y no crea nada (el caso del paquete que se saltaba el validador)
    let r = await llamar('/api/publicar', cuerpo());
    assert.equal(r.status, 412);
    assert.match(r.error, /no pasó la revisión/);
    assert.equal(creados(), 0);

    // 2) revisar (el validador aprueba) → publicar con el mismo contenido: sale
    r = await llamar('/api/revisar', cuerpo());
    assert.equal(r.ok, true);
    // 2b) cambiar el precio después de revisar: otro contenido, rechazado
    r = await llamar('/api/publicar', cuerpo({ precio: 46000 }));
    assert.equal(r.status, 412);
    assert.equal(creados(), 0);
    // 2b') cambiar solo la descripción después de revisar: también (va aparte del ítem pero se sella con él)
    r = await llamar('/api/publicar', cuerpo({ descripcion: 'Otra descripción' }));
    assert.equal(r.status, 412);
    assert.equal(creados(), 0);
    // 2c) cambiar el paquete después de revisar: también
    r = await llamar('/api/publicar', cuerpo({ paquete: { pesoG: '1600', largoCm: '40', anchoCm: '30', altoCm: '15' } }));
    assert.equal(r.status, 412);
    // 2d) el contenido revisado, tal cual: publica (y la descripción, aparte, también)
    r = await llamar('/api/publicar', cuerpo());
    assert.equal(r.status, 200);
    assert.equal(r.id, 'MLA999000001');
    assert.equal(creados(), 1);
    assert.ok(llamadas.includes('POST /items/MLA999000001/description'));

    // 3) la revisión se gasta: repetir el mismo POST no crea una segunda publicación
    r = await llamar('/api/publicar', cuerpo());
    assert.equal(r.status, 412);
    assert.equal(creados(), 1);

    // 4) una foto sin id nunca fue revisada: se rechaza antes de subir nada
    const subidasAntes = llamadas.filter(l => l.includes('/pictures/')).length;
    r = await llamar('/api/publicar', cuerpo({}, [{ id: 'p1' }, { dataUrl: 'data:image/jpeg;base64,AAAA' }]));
    assert.equal(r.status, 412);
    assert.equal(llamadas.filter(l => l.includes('/pictures/')).length, subidasAntes);

    // 5) el validador rechaza con errores: no queda marca, publicar falla
    validador = () => ({ status: 400, cuerpo: { cause: [{ type: 'error', code: 'item.attribute.invalid', message: 'atributo inválido' }] } });
    r = await llamar('/api/revisar', cuerpo({ titulo: 'Otro título' }));
    assert.equal(r.ok, false);
    r = await llamar('/api/publicar', cuerpo({ titulo: 'Otro título' }));
    assert.equal(r.status, 412);
    assert.equal(creados(), 1);

    // 6) solo avisos (type warning): se puede publicar
    validador = () => ({ status: 400, cuerpo: { cause: [{ type: 'warning', code: 'shipping.lost_me2_by_catalog', message: 'aviso' }] } });
    r = await llamar('/api/revisar', cuerpo({ titulo: 'Con aviso' }));
    assert.equal(r.ok, true);
    assert.equal(r.avisos.length, 1);
    r = await llamar('/api/publicar', cuerpo({ titulo: 'Con aviso' }));
    assert.equal(r.status, 200);
    assert.equal(creados(), 2);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

/* Contrato con MercadoLibre REAL: respuestas públicas grabadas con tools/grabar-fixtures.mjs
   (8 rubros distintos). Si ML cambia la forma, se vuelve a grabar y estos tests lo dicen. */
const contrato = JSON.parse(readFileSync(new URL('./fixtures/contrato-ml.json', import.meta.url)));

test('contrato real: domain_discovery y categoría tienen los campos que el Worker lee', () => {
  assert.ok(contrato.casos.length >= 6, 'pocos rubros grabados');
  for (const c of contrato.casos) {
    const d = c.discovery[0];
    for (const k of ['category_id', 'category_name', 'domain_name']) assert.equal(typeof d[k], 'string', `${c.busqueda}: discovery.${k}`);
    assert.match(d.category_id, /^MLA\d+$/);
    const cat = c.categoria;
    assert.equal(cat.id, d.category_id);
    assert.ok(Array.isArray(cat.path_from_root) && cat.path_from_root.every(p => typeof p.name === 'string'), `${c.busqueda}: path_from_root`);
    assert.ok(Number.isFinite(cat.settings?.max_title_length) && cat.settings.max_title_length >= 30, `${c.busqueda}: max_title_length`);
    assert.ok(Number.isFinite(cat.settings?.max_pictures_per_item), `${c.busqueda}: max_pictures_per_item`);
    assert.ok(cat.settings?.minimum_price === undefined || cat.settings.minimum_price === null || Number.isFinite(cat.settings.minimum_price), `${c.busqueda}: minimum_price`);
  }
});

test('contrato real: elegirAtributos con los atributos de 8 categorías reales, nuevo y usado', () => {
  for (const c of contrato.casos) {
    assert.ok(Array.isArray(c.atributos) && c.atributos.length > 10, `${c.busqueda}: atributos`);
    for (const condicion of ['nuevo', 'usado']) {
      const el = elegirAtributos(c.atributos, condicion);
      assert.ok(el.length > 0, `${c.busqueda}/${condicion}: vacío`);
      assert.equal(new Set(el.map(a => a.id)).size, el.length, `${c.busqueda}/${condicion}: ids repetidos`);
      assert.ok(el.filter(a => !a.requerido).length <= 12);
      for (const a of el) {
        assert.equal(typeof a.id, 'string');
        assert.equal(typeof a.nombre, 'string', `${c.busqueda}: ${a.id} sin nombre`);
        assert.equal(typeof a.tipo, 'string', `${c.busqueda}: ${a.id} sin value_type`);
        assert.ok(Array.isArray(a.opciones) && Array.isArray(a.unidades));
        assert.ok(a.opciones.every(o => o.id && o.nombre), `${c.busqueda}: ${a.id} opción rara`);
      }
      // lo que ML marca como obligatorio para esa condición tiene que aparecer
      const obligatorios = c.atributos.filter(a => { const t = a.tags || {}; return (t.required || t.catalog_required || t.conditional_required || (condicion === 'nuevo' && t.new_required)) && !t[condicion === 'nuevo' ? 'new_hidden' : 'used_hidden'] && !t.read_only && !t.fixed && !t.inferred && !['ITEM_CONDITION', 'EMPTY_GTIN_REASON', 'SELLER_SKU'].includes(a.id); });
      const ids = new Set(el.map(a => a.id));
      assert.ok(obligatorios.every(a => ids.has(a.id)), `${c.busqueda}/${condicion}: falta un obligatorio`);
    }
  }
});

test('contrato real: GRADING (used_hidden) no se pide en auriculares ni heladera usados; lo oculto nunca se elige', () => {
  const ocultoPara = { nuevo: 'new_hidden', usado: 'used_hidden' };
  for (const c of contrato.casos) {
    for (const condicion of ['nuevo', 'usado']) {
      const ids = new Set(elegirAtributos(c.atributos, condicion).map(a => a.id));
      for (const a of c.atributos) {
        if (a.tags?.[ocultoPara[condicion]]) assert.ok(!ids.has(a.id), `${c.busqueda}/${condicion}: ${a.id} está oculto para esa condición`);
      }
    }
  }
  for (const rubro of ['auriculares bluetooth', 'heladera no frost']) {
    const c = contrato.casos.find(x => x.busqueda === rubro);
    assert.ok(c.atributos.some(a => a.id === 'GRADING' && a.tags?.used_hidden), `${rubro}: el fixture ya no tiene GRADING used_hidden`);
    assert.ok(!elegirAtributos(c.atributos, 'usado').some(a => a.id === 'GRADING'), `${rubro}: GRADING en usado`);
  }
  // Una condición sin tag oculto no pierde atributos (reacondicionado no usa used_hidden).
  const hid = [{ id: 'GRADING', name: 'Gradación', value_type: 'list', tags: { used_hidden: true, conditional_required: true }, values: [] }];
  assert.equal(elegirAtributos(hid, 'usado').length, 0);
  assert.equal(elegirAtributos(hid, 'reacondicionado').length, 1);
});

test('aplicarDefaults: UNITS_PER_PACK vacío va con 1 (ML corrige 10 a 1); un valor ya cargado no se pisa', () => {
  const r = aplicarDefaults([
    { id: 'UNITS_PER_PACK', tipo: 'number', valor: '', opciones: [] },
    { id: 'UNITS_PER_PACK', tipo: 'number', valor: '6', opciones: [] }
  ]);
  assert.equal(r[0].valor, '1');
  assert.equal(r[1].valor, '6');
  // y el contrato real de la mesa ratona: el atributo llega al ítem como 1
  const mesa = contrato.casos.find(x => x.busqueda === 'mesa ratona de madera');
  const el = aplicarDefaults(elegirAtributos(mesa.atributos, 'usado'));
  assert.equal(el.find(a => a.id === 'UNITS_PER_PACK').valor, '1');
});

test('contrato real: atributoParaML arma un atributo válido con cada opción real', () => {
  for (const c of contrato.casos) {
    for (const a of elegirAtributos(c.atributos, 'usado').filter(x => x.opciones.length)) {
      const o = a.opciones[0];
      const r = atributoParaML(a, o.nombre);
      assert.equal(r.id, a.id);
      assert.equal(r.value_id, o.id, `${c.busqueda}: ${a.id} no encontró su propia opción`);
    }
  }
});

test('leerVisitas: entiende el mapa documentado, la lista y el ítem suelto; descarta lo raro', () => {
  assert.deepEqual(leerVisitas({ MLA1: 12, MLA2: 0 }), { MLA1: 12, MLA2: 0 });
  assert.deepEqual(leerVisitas([{ item_id: 'MLA1', total_visits: 7 }, { id: 'MLA2', visits: 3 }]), { MLA1: 7, MLA2: 3 });
  assert.deepEqual(leerVisitas({ item_id: 'MLA1', total_visits: 9, results: [] }), { MLA1: 9 });
  assert.deepEqual(leerVisitas({ MLA1: { total_visits: 5 } }), { MLA1: 5 });
  assert.deepEqual(leerVisitas({ message: 'Not found', status: 404, MLA1: null }), {});
  assert.deepEqual(leerVisitas(null), {});
  assert.deepEqual(leerVisitas([]), {});
});

test('separarCausas: la guía de talles de ropa y calzado se explica, sin el código técnico', () => {
  for (const code of ['missing.fashion_grid.grid_id.values', 'invalid.fashion_grid.grid_id.values']) {
    const r = separarCausas({ cause: [{ type: 'error', code, message: 'Attribute [SIZE_GRID_ID] is missing' }] });
    assert.equal(r.errores.length, 1);
    assert.match(r.errores[0], /guía de talles/);
    assert.match(r.errores[0], /Publicala directo desde MercadoLibre/);
    assert.doesNotMatch(r.errores[0], /SIZE_GRID_ID|fashion_grid/);
  }
});

test('armarSeguimiento: preguntas null = no se pudo consultar, no "cero preguntas"', () => {
  const items = [{ id: 'MLA1', status: 'active', sold_quantity: 0, available_quantity: 1, price: 10 }];
  assert.equal(armarSeguimiento(items, {}, null).MLA1.preguntas, null);
  assert.equal(armarSeguimiento(items, {}, []).MLA1.preguntas, 0);
});

test('elegirAtributos: nunca pide SIZE_GRID_ID ni ids de grilla (ML los asigna y rechaza el texto libre)', () => {
  const zap = contrato.casos.find(x => x.categoria.id === 'MLA109027');
  assert.ok(zap.atributos.some(a => a.id === 'SIZE_GRID_ID' && a.value_type === 'grid_id'), 'el fixture ya no tiene SIZE_GRID_ID');
  for (const condicion of ['nuevo', 'usado']) {
    const ids = elegirAtributos(zap.atributos, condicion).map(a => a.id);
    assert.ok(!ids.includes('SIZE_GRID_ID') && !ids.includes('SIZE_GRID_ROW_ID'), condicion);
    assert.ok(ids.includes('SIZE') && ids.includes('GENDER'), 'el talle y el género siguen yendo');
  }
  for (const c of contrato.casos) for (const a of elegirAtributos(c.atributos, 'usado')) assert.ok(!/grid/.test(a.tipo), `${c.busqueda}: ${a.id} es de grilla`);
});

await testA('Worker: preguntas y visitas con permisos bloqueados o formas distintas, sin tocar nada real', async () => {
  const { default: worker } = await import('./worker.js');
  const fetchOriginal = globalThis.fetch;
  const llamadas = [];
  let modo = 'bloqueado';
  const bloqueo = { blocked_by: 'PolicyAgent', code: 'PA_UNAUTHORIZED_RESULT_FROM_POLICIES', message: 'At least one policy returned UNAUTHORIZED.', status: 403 };
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    const responder = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return responder(200, { id: 77, nickname: 'prueba', tags: [] });
    if (ruta.startsWith('/items?ids=')) return responder(200, [
      { code: 200, body: { id: 'MLA1', status: 'active', sold_quantity: 0, available_quantity: 1, price: 100 } },
      { code: 200, body: { id: 'MLA2', status: 'active', sold_quantity: 0, available_quantity: 1, price: 200 } }]);
    // Con la cuenta real (12/11/2026): /visits/items?ids=A,B da 400 "maximum amount of items to query is 1" (un ítem por llamada).
    const idVisita = (/^\/visits\/items\?ids=([^&]+)/.exec(ruta) || /^\/items\/([^/]+)\/visits\/time_window/.exec(ruta) || [])[1];
    if (ruta.startsWith('/visits/items')) {
      if (idVisita.includes(',')) return responder(400, { code: 'validation_parameters', message: 'maximum amount of items to query is 1' });
      if (modo === 'bloqueado') return responder(403, bloqueo);
      if (modo === 'ventana') return responder(400, { code: 'validation_parameters', message: 'invalid parameters' });
      if (modo === 'lista') return responder(200, [{ item_id: idVisita, total_visits: { MLA1: 4, MLA2: 6 }[idVisita] }]);
      return responder(200, { [idVisita]: { MLA1: 11, MLA2: 0 }[idVisita] });
    }
    if (ruta.includes('/visits/time_window')) return modo === 'ventana' ? responder(200, { item_id: idVisita, total_visits: { MLA1: 8, MLA2: 1 }[idVisita], results: [] })
      : modo === 'bloqueado' ? responder(403, bloqueo) : responder(404, { message: 'no simulada' });
    if (ruta.startsWith('/my/received_questions/search')) return modo === 'nuevo-ok' ? responder(200, { questions: [{ id: 5, item_id: 'MLA1', text: 'Hola', date_created: 'x' }] }) : responder(403, bloqueo);
    if (ruta.startsWith('/questions/search?seller_id=77')) return modo === 'viejo-ok' ? responder(200, { questions: [{ id: 6, item_id: 'MLA2', text: 'Envían?', date_created: 'y' }] }) : responder(403, bloqueo);
    if (ruta === '/answers') return responder(403, bloqueo);
    return responder(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 77, vence: Date.now() + 3600e3 }));
    await kv.put('regs', JSON.stringify([
      { id: 'aaaa1111', titulo: 'Uno', estado: 'publicada', mlId: 'MLA1' }, { id: 'bbbb2222', titulo: 'Dos', estado: 'publicada', mlId: 'MLA2' }]));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (metodo, ruta, cuerpo) => {
      const r = await worker.fetch(new Request(`https://w.test${ruta}`, { method: metodo, body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: r.status, ...(await r.json()) };
    };

    // 1) los dos recursos de preguntas bloqueados: error claro con el permiso a activar, y se probaron los dos
    let r = await llamar('GET', '/api/preguntas');
    assert.equal(r.status, 403);
    assert.match(r.error, /Comunicaciones pre y post venta/);
    assert.match(r.error, /Volver a conectar/);
    assert.ok(llamadas.some(l => l.startsWith('GET /my/received_questions')) && llamadas.some(l => l.startsWith('GET /questions/search?seller_id=77')));

    // 2) el recurso nuevo bloqueado pero el documentado por vendedor anda: se usa ese
    modo = 'viejo-ok';
    r = await llamar('GET', '/api/preguntas');
    assert.equal(r.status, 200);
    assert.equal(r.preguntas.length, 1);
    assert.equal(r.preguntas[0].registroId, 'bbbb2222');

    // 3) seguimiento con todo bloqueado: el estado sale, visitas y preguntas en null (no en 0) y el diagnóstico dice por qué
    modo = 'bloqueado';
    r = await llamar('GET', '/api/seguimiento?forzar=1');
    assert.equal(r.status, 200);
    assert.equal(r.registros.aaaa1111.estado, 'activa');
    assert.equal(r.registros.aaaa1111.visitas, null);
    assert.equal(r.registros.aaaa1111.preguntas, null);
    assert.equal(r.diagnostico.visitas.estado, 403);
    assert.equal(r.diagnostico.visitas.codigo, 'PA_UNAUTHORIZED_RESULT_FROM_POLICIES');
    assert.equal(r.diagnostico.preguntas.estado, 403);
    assert.ok(!JSON.stringify(r.diagnostico).includes('"t"'), 'el diagnóstico no lleva token');

    // 4) visitas como lista [{item_id,total_visits}] y preguntas por el recurso nuevo
    modo = 'lista';
    r = await llamar('GET', '/api/seguimiento?forzar=1');
    assert.equal(r.registros.aaaa1111.visitas, 4);
    assert.equal(r.registros.bbbb2222.visitas, 6);
    assert.equal(r.diagnostico.visitas.forma, 'lista');
    assert.equal(r.diagnostico.visitas.conDatos, 2);
    // un ítem por llamada: nunca "MLA1,MLA2" juntos (ML contesta 400 "maximum amount of items to query is 1")
    assert.ok(!llamadas.some(l => /^GET \/visits\/items\?ids=[^&]*,/.test(l)));
    assert.ok(llamadas.includes('GET /visits/items?ids=MLA1') && llamadas.includes('GET /visits/items?ids=MLA2'));

    // 4b) /visits/items falla con 400: se prueba el total de 90 días de cada ítem y se informa qué pasó con cada intento
    modo = 'ventana';
    r = await llamar('GET', '/api/seguimiento?forzar=1');
    assert.equal(r.registros.aaaa1111.visitas, 8);
    assert.equal(r.registros.bbbb2222.visitas, 1);
    assert.equal(r.diagnostico.visitas.via, 'visits/time_window');
    assert.equal(r.diagnostico.visitas.intentos.length, 4);
    assert.equal(r.diagnostico.visitas.intentos[0].estado, 400);
    assert.equal(r.diagnostico.visitas.intentos[0].codigo, 'validation_parameters');
    assert.equal(r.diagnostico.visitas.intentos[0].mensaje, 'invalid parameters');
    assert.ok(llamadas.includes('GET /items/MLA1/visits/time_window?last=90&unit=day'));

    // 5) visitas como mapa documentado + preguntas por el recurso nuevo
    modo = 'nuevo-ok';
    r = await llamar('GET', '/api/seguimiento?forzar=1');
    assert.equal(r.registros.aaaa1111.visitas, 11);
    assert.equal(r.registros.aaaa1111.preguntas, 1);
    assert.equal(r.registros.bbbb2222.preguntas, 0);
    assert.equal(r.diagnostico.preguntas.via, 'my/received_questions');

    // 6) responder con el permiso bloqueado: mensaje claro (esto simula el rechazo, no se envía nada real)
    r = await llamar('POST', '/api/preguntas/5/responder', { texto: 'Sí, hay stock' });
    assert.equal(r.status, 403);
    assert.match(r.error, /Comunicaciones pre y post venta/);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

await testA('Worker: con el token vencido, pedidos simultáneos comparten UN solo refresco (el refresh token es de un solo uso)', async () => {
  const { default: worker } = await import('./worker.js');
  const fetchOriginal = globalThis.fetch;
  let refrescos = 0;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    const responder = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/oauth/token') {
      refrescos++;
      await new Promise(r => setTimeout(r, 20));
      // el refresh token es de un solo uso: el segundo intento falla, como en MercadoLibre real
      return refrescos === 1 ? responder(200, { access_token: 'nuevo', refresh_token: 'r2', user_id: 1, expires_in: 21600 }) : responder(400, { error: 'invalid_grant' });
    }
    if (ruta === '/users/me') return responder(200, { id: 1, nickname: 'prueba', tags: [] });
    return responder(404, {});
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 'viejo', refresh_token: 'r1', user_id: 1, vence: Date.now() - 1000 }));
    const env = { KV: kv, APP_SECRET: 's', ML_CLIENT_ID: 'i', ML_CLIENT_SECRET: 'c', ANTHROPIC_API_KEY: 'a' };
    const pedir = () => worker.fetch(new Request('https://w.test/api/estado', { headers: { origin: 'http://localhost:5610', 'x-clave': 's' } }), env).then(async r => ({ status: r.status, ...(await r.json()) }));
    const rs = await Promise.all([pedir(), pedir(), pedir()]);
    assert.equal(refrescos, 1, 'se refrescó más de una vez');
    for (const r of rs) {
      assert.equal(r.status, 200);
      assert.equal(r.conectado, true);
      assert.ok(r.token.venceEnMin > 300, 'el token nuevo dura ~6 h');
      assert.match(r.token.ultimoRefresco, /^\d{4}-\d\d-\d\dT/);
    }
    assert.ok(!JSON.stringify(rs).includes('nuevo') && !JSON.stringify(rs).includes('r2'), 'la respuesta no debe incluir el token');
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

/* Scripts de validación contra ML real (tools/validar-*.mjs): sin clave no hacen nada y no filtran datos. */
import { spawnSync } from 'node:child_process';
const herramienta = n => fileURLToPath(new URL(`../tools/${n}`, import.meta.url));
const correr = (n, args = [], env = {}) => spawnSync(process.execPath, [herramienta(n), ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } });

test('tools/validar-*: sin VENDELOYA_CLAVE terminan con error claro y sin tocar la red', () => {
  for (const s of ['validar-comision.mjs', 'validar-token.mjs', 'validar-seguimiento.mjs', 'validar-preguntas.mjs']) {
    const r = correr(s);
    assert.equal(r.status, 1, s);
    assert.match(r.stderr + r.stdout, /Falta la variable VENDELOYA_CLAVE/, s);
  }
});

test('tools/validar-lote --seco: 8 borradores reales, ninguno con campos faltantes, la mitad con me2', () => {
  const r = correr('validar-lote.mjs', ['--seco']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^8 borradores de prueba \(4 con Mercado Envíos y paquete\)/);
  const lineas = r.stdout.split('\n').filter(l => l.startsWith('- '));
  assert.equal(lineas.length, 8);
  assert.ok(lineas.every(l => l.includes('| faltan: 0 |')), r.stdout);
  assert.equal(lineas.filter(l => l.endsWith('shipping: me2')).length, 4);
  assert.equal(lineas.filter(l => l.endsWith('shipping: not_specified')).length, 4);
});

test('tools/_cliente forma(): muestra la estructura sin los valores', async () => {
  const { forma } = await import('../tools/_cliente.mjs');
  assert.deepEqual(forma({ id: 'MLA1', nombre: 'Juan Pérez', n: 3, ok: true, x: null, l: [{ a: 'q' }, { a: 'r' }] }),
    { id: 'string', nombre: 'string', n: 'number', ok: 'boolean', x: 'null', l: [{ a: 'string' }, '… 2 en total'] });
});

/* Respaldo del historial: qué se importa de un archivo (respaldo.js, el mismo que carga la app). */
import { createRequire } from 'node:module';
const { planImportacion, resumenImportacion } = createRequire(import.meta.url)('../respaldo.js');

test('respaldo: importa solo lo nuevo, no pisa lo existente y descarta lo inválido', () => {
  const reg = (id, extra = {}) => ({ id, creado: 'x', fotos: [{ id: 'f' }], thumb: 't', estado: 'borrador', basura: 1, ...extra });
  const archivo = { app: 'VendeloYa', exportado: '2026-11-07', registros: [
    reg('aaaaaaaa-1'), reg('bbbbbbbb-2'), reg('bbbbbbbb-2'), reg('corto'), reg('cccccccc-3', { fotos: 'no' }),
    null, { id: 'dddddddd-4' }, reg('eeeeeeee-5', { ml: { id: 'MLA1', permalink: 'p' }, estado: 'publicada' })
  ] };
  const plan = planImportacion(archivo, new Set(['aaaaaaaa-1']));
  assert.equal(plan.ok, true);
  assert.deepEqual(plan.importar.map(r => r.id), ['bbbbbbbb-2', 'eeeeeeee-5']);
  assert.deepEqual(plan.yaExistian, ['aaaaaaaa-1']);
  assert.deepEqual(plan.invalidos.map(i => i.n), [3, 4, 5, 6, 7]);
  assert.deepEqual(Object.keys(plan.importar[0].cambios).sort(), ['estado', 'fotos', 'thumb']);   // 'basura' y 'creado' no entran
  assert.equal(plan.importar[1].cambios.ml.id, 'MLA1');
  assert.equal(resumenImportacion(plan, 2), '2 registros cargados · 1 ya estaba (no se pisan) · 5 inválidos descartados');
});

test('respaldo: rechaza archivos que no son de VendeloYa, sin registros o demasiado grandes', () => {
  for (const malo of [null, [], 'x', { app: 'Otra', registros: [] }, { app: 'VendeloYa' }, { app: 'VendeloYa', registros: {} }])
    assert.equal(planImportacion(malo, []).ok, false, JSON.stringify(malo));
  const muchos = { app: 'VendeloYa', registros: Array.from({ length: 201 }, (_, i) => ({ id: `registro-${String(i).padStart(4, '0')}`, estado: 'borrador' })) };
  assert.match(planImportacion(muchos, []).error, /máximo es 200/);
  assert.equal(planImportacion({ app: 'VendeloYa', registros: [] }, []).importar.length, 0);
});

/* ---- Guías de talles (ropa y calzado) ---- */
const guiaFalsa = (id = '426238', type = 'STANDARD') => ({
  id, type, names: { MLA: 'Guía de talles Standard de calzado de hombre' }, main_attribute_id: 'AR_SIZE',
  rows: ['40', '41', '42'].map((n, i) => ({ id: `${id}:${i + 1}`, attributes: [
    { id: 'SIZE', values: [{ name: `${n} AR` }] }, { id: 'AR_SIZE', values: [{ name: `${n} AR` }] },
    { id: 'M_US_SIZE', values: [{ name: `${8.5 + i / 2} US`.replace('.', ',') }] }] }))
});

test('guía de talles: la categoría de zapatillas pide guía y GENDER es lo que define la búsqueda', () => {
  const zap = contrato.casos.find(x => x.categoria.id === 'MLA109027');
  const r = requisitosDeGuia(zap.atributos);
  assert.equal(r.pide, true);
  assert.deepEqual(r.plantilla, ['GENDER']);
  for (const c of contrato.casos.filter(x => x.categoria.id !== 'MLA109027')) assert.equal(requisitosDeGuia(c.atributos).pide, false, c.busqueda);
});

test('guía de talles: el cuerpo de la búsqueda lleva dominio sin prefijo, vendedor, género y marca; avisa si falta el género', () => {
  const req = { pide: true, plantilla: ['GENDER'] };
  const atributos = [{ id: 'GENDER', valor: 'Hombre' }, { id: 'BRAND', valor: 'Adidas' }, { id: 'COLOR', valor: 'Negro' }];
  const { cuerpo, faltan } = armarBusquedaGuia({ dominio: 'MLA-SNEAKERS', sitio: 'MLA', vendedor: 123, requisitos: req, atributos });
  assert.equal(cuerpo.domain_id, 'SNEAKERS');
  assert.equal(cuerpo.site_id, 'MLA');
  assert.equal(cuerpo.seller_id, 123);
  assert.deepEqual(cuerpo.attributes, [{ id: 'GENDER', values: [{ name: 'Hombre' }] }, { id: 'BRAND', values: [{ name: 'Adidas' }] }]);
  assert.deepEqual(faltan, []);
  assert.deepEqual(armarBusquedaGuia({ dominio: 'MLA-SNEAKERS', vendedor: 1, requisitos: req, atributos, sinMarca: true }).cuerpo.attributes.map(a => a.id), ['GENDER']);
  assert.deepEqual(armarBusquedaGuia({ dominio: 'SNEAKERS', vendedor: 1, requisitos: req, atributos: [{ id: 'BRAND', valor: 'X' }] }).faltan, ['GENDER']);
});

test('guía de talles: elige la de la marca, si no la estándar, si no una propia; nunca una de otra marca', () => {
  const ch = (id, type, nombre) => ({ id, type, names: { MLA: nombre } });
  const lista = [ch('1', 'BRAND', 'Guía de calzado de mujer de adidas'), ch('2', 'SPECIFIC', 'Mi guía'), ch('3', 'STANDARD', 'Standard')];
  assert.equal(elegirGuia(lista, 'adidas').id, '1');
  assert.equal(elegirGuia(lista, 'Nike').id, '3');   // la de adidas no sirve para Nike
  assert.equal(elegirGuia(lista, '').id, '3');
  assert.equal(elegirGuia([lista[1]], 'Nike').id, '2');
  assert.equal(elegirGuia([], 'Nike'), null);
  assert.equal(elegirGuia([{ type: 'STANDARD' }], ''), null);
});

test('guía de talles: la fila sale del talle (por nombre, por número, en cualquier columna) o no hay fila', () => {
  const g = guiaFalsa();
  assert.deepEqual(filaDeGuia(g, '41 AR'), { fila: '426238:2', talle: '41 AR' });
  assert.deepEqual(filaDeGuia(g, '41'), { fila: '426238:2', talle: '41 AR' });
  assert.deepEqual(filaDeGuia(g, '9,5 US'), { fila: '426238:3', talle: '42 AR' });
  assert.deepEqual(filaDeGuia(g, '9'), { fila: '426238:2', talle: '41 AR' });   // "9 US" en otra columna
  // el número del talle principal gana sobre el mismo número en otra columna (largo del pie, etc.)
  const guia2 = { rows: [
    { id: '7:1', attributes: [{ id: 'SIZE', values: [{ name: 'M' }] }, { id: 'FOOT_LENGTH', values: [{ name: '41 cm' }] }] },
    { id: '7:2', attributes: [{ id: 'SIZE', values: [{ name: '41 AR' }] }] }] };
  assert.deepEqual(filaDeGuia(guia2, '41'), { fila: '7:2', talle: '41 AR' });
  assert.equal(filaDeGuia(g, '50'), null);
  assert.equal(filaDeGuia(g, ''), null);
  assert.equal(filaDeGuia({ rows: [] }, '40'), null);
  assert.deepEqual(tallesDeGuia(g), ['40 AR', '41 AR', '42 AR']);
});

test('guía de talles: aplicarGuia deja el talle de la fila y armarItem manda SIZE_GRID_ID y SIZE_GRID_ROW_ID; sin guía no manda nada', () => {
  const base = { titulo: 'Zapatillas', categoria: 'MLA109027', precio: 30000, condicion: 'usado', cantidad: 1, fotos: ['f'], envio: 'retiro',
    atributos: [{ id: 'SIZE', valor: '41', opciones: [{ id: '1', nombre: '41' }] }, { id: 'GENDER', valor: 'Hombre', opciones: [] }] };
  const p = aplicarGuia(base, guiaFalsa(), { fila: '426238:2', talle: '41 AR' });
  assert.equal(p.atributos.filter(a => a.id === 'SIZE').length, 1);
  assert.equal(p.atributos.find(a => a.id === 'SIZE').valor, '41 AR');
  const item = armarItem(p, { userProducts: true });
  assert.deepEqual(item.attributes.find(a => a.id === 'SIZE_GRID_ID'), { id: 'SIZE_GRID_ID', value_name: '426238' });
  assert.deepEqual(item.attributes.find(a => a.id === 'SIZE_GRID_ROW_ID'), { id: 'SIZE_GRID_ROW_ID', value_name: '426238:2' });
  assert.equal(item.attributes.find(a => a.id === 'SIZE').value_name, '41 AR');
  assert.ok(!armarItem(base, { userProducts: true }).attributes.some(a => /GRID/.test(a.id)));
  assert.equal(base.atributos[0].valor, '41', 'no muta la publicación original');
});

await testA('Worker: ropa y calzado buscan la guía (solo lectura), la asocian al ítem y nunca crean una', async () => {
  const { default: worker } = await import('./worker.js');
  const zap = contrato.casos.find(x => x.categoria.id === 'MLA109027');
  const llamadas = [];
  const busquedas = [];
  let charts = [{ id: '426238', type: 'STANDARD', names: { MLA: 'Standard' } }];
  let vaciaConMarca = false;   // simula que con la marca en el filtro no hay guía, y sin ella sí
  let validador = () => ({ status: 200, cuerpo: {} });
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return r(200, { id: 77, nickname: 'prueba', tags: ['user_product_seller'] });
    if (ruta === '/categories/MLA109027/attributes') return r(200, zap.atributos);
    if (ruta === '/categories/MLA109027') return r(200, zap.categoria);
    if (ruta === '/categories/MLA5232/attributes') return r(200, contrato.casos.find(x => x.categoria.id === 'MLA5232').atributos);
    if (ruta.startsWith('/sites/MLA/domain_discovery/search')) return r(200, zap.discovery);
    if (ruta === '/catalog/charts/search') { const cuerpoBusqueda = JSON.parse(init.body);
      busquedas.push({ cuerpo: cuerpoBusqueda, caller: init.headers['x-caller-id'] });
      return r(200, { charts: vaciaConMarca && cuerpoBusqueda.attributes.some(a => a.id === 'BRAND') ? [] : charts }); }
    if (ruta === '/catalog/charts/426238') return r(200, guiaFalsa());
    if (ruta === '/items/validate') { const v = validador(JSON.parse(init.body)); return r(v.status, v.cuerpo); }
    if (ruta === '/items') return r(201, { id: 'MLA999000002', permalink: 'p', status: 'active' });
    if (ruta.endsWith('/description')) return r(201, {});
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 77, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo) => {
      const res = await worker.fetch(new Request(`https://w.test${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: res.status, ...(await res.json()) };
    };
    const pub = (talle, extra = {}) => ({ titulo: 'Zapatillas running', categoria: 'MLA109027', precio: 30000, condicion: 'usado', cantidad: 1, tipoPublicacion: 'gold_special',
      envio: 'retiro', descripcion: 'Casi nuevas',
      atributos: [{ id: 'SIZE', valor: talle, opciones: [] }, { id: 'GENDER', valor: 'Hombre', opciones: [] }, { id: 'BRAND', valor: 'Adidas', opciones: [] }], ...extra });
    const cuerpo = (talle, extra) => ({ publicacion: pub(talle, extra), fotos: [{ id: 'p1' }] });

    // el explorador de solo lectura
    const g = await llamar('/api/guia-talles', { categoria: 'MLA109027', atributos: pub('41').atributos });
    assert.equal(g.pide, true);
    assert.equal(g.elegida.id, '426238');
    assert.deepEqual(g.talles, ['40 AR', '41 AR', '42 AR']);
    assert.equal(busquedas[0].cuerpo.domain_id, 'SNEAKERS');
    assert.equal(busquedas[0].cuerpo.seller_id, 77);
    assert.equal(busquedas[0].caller, '77');

    // revisar: la guía queda en el ítem que se valida
    let visto = null;
    validador = item => { visto = item; return { status: 200, cuerpo: {} }; };
    let r = await llamar('/api/revisar', cuerpo('41'));
    assert.equal(r.ok, true);
    assert.equal(r.guia.fila, '426238:2');
    assert.ok(visto.attributes.some(a => a.id === 'SIZE_GRID_ID' && a.value_name === '426238'));
    assert.ok(visto.attributes.some(a => a.id === 'SIZE_GRID_ROW_ID' && a.value_name === '426238:2'));
    // publicar con el mismo contenido: sale, con la misma guía
    r = await llamar('/api/publicar', cuerpo('41'));
    assert.equal(r.status, 200);

    // un talle que no está en la guía: error claro y no se valida ni se publica
    const antes = llamadas.filter(l => l === 'POST /items/validate').length;
    r = await llamar('/api/revisar', cuerpo('50'));
    assert.equal(r.ok, false);
    assert.match(r.errores[0], /no está en la guía de talles.*40 AR, 41 AR, 42 AR/);
    assert.equal(llamadas.filter(l => l === 'POST /items/validate').length, antes);

    // sin guía de la marca: reintenta sin la marca y usa la estándar
    vaciaConMarca = true;
    const intentos = busquedas.length;
    r = await llamar('/api/revisar', cuerpo('42'));
    assert.equal(r.ok, true);
    assert.equal(r.guia.id, '426238');
    assert.equal(busquedas.length - intentos, 2);
    assert.ok(!busquedas.at(-1).cuerpo.attributes.some(a => a.id === 'BRAND'));
    vaciaConMarca = false;

    // sin guía en MercadoLibre: se dice, y NO se crea nada
    charts = [];
    r = await llamar('/api/revisar', cuerpo('41'));
    assert.equal(r.ok, false);
    assert.match(r.errores[0], /no tiene una guía de talles estándar/);
    assert.match(r.errores[0], /Nico/);

    // jamás se escribe en /catalog/charts (crear, modificar o borrar guías)
    assert.ok(!llamadas.some(l => /^(POST|PUT|DELETE|PATCH) \/catalog\/charts(?!\/search)/.test(l)), llamadas.filter(l => l.includes('charts')).join(' | '));
    // una categoría sin guía (taladro) no busca nada
    const buscadas = llamadas.filter(l => l === 'POST /catalog/charts/search').length;
    assert.equal((await llamar('/api/guia-talles', { categoria: 'MLA5232' })).pide, false);
    assert.equal(llamadas.filter(l => l === 'POST /catalog/charts/search').length, buscadas);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

/* ---------- varios talles y editar lo publicado ---------- */

test('cambioPublicacion stock: entero de 1 a 999999; rechaza 0, negativos, decimales, vacío y texto', () => {
  assert.deepEqual(cambioPublicacion('stock', 5), { available_quantity: 5 });
  assert.deepEqual(cambioPublicacion('stock', '12'), { available_quantity: 12 });
  assert.deepEqual(cambioPublicacion('stock', 999999), { available_quantity: 999999 });
  for (const malo of [0, -3, 2.5, '', null, undefined, 'abc', 1000000, NaN]) {
    assert.throws(() => cambioPublicacion('stock', malo), /stock tiene que ser/, `debería rechazar ${String(malo)}`);
  }
  assert.deepEqual(cambioPublicacion('precio', '85000.4'), { price: 85000 }, 'el precio sigue igual');
});

test('validarDescripcion: la deja en texto plano y no acepta vacía', () => {
  assert.equal(validarDescripcion('  Hola <b>mundo</b> 😀\r\n\r\n\r\n\r\nChau  '), 'Hola mundo\n\nChau');
  assert.throws(() => validarDescripcion(''), /Escribí la descripción/);
  assert.throws(() => validarDescripcion('  <p> </p> 😀 '), /Escribí la descripción/);
  assert.throws(() => validarDescripcion(null), /Escribí la descripción/);
  assert.throws(() => validarDescripcion('a'.repeat(50001)), /demasiado larga/);
});

test('limpiarTalles: sin vacíos ni repetidos (sin importar mayúsculas), separa por coma, punto y coma o línea, y tope', () => {
  assert.deepEqual(limpiarTalles('40, 41;42\n43,, 41 ,  '), ['40', '41', '42', '43']);
  assert.deepEqual(limpiarTalles(['M', ' m ', 'L', '', null, 'XL']), ['M', 'L', 'XL']);
  assert.deepEqual(limpiarTalles('41  AR,41 ar'), ['41 AR']);
  assert.deepEqual(limpiarTalles(undefined), []);
  assert.deepEqual(limpiarTalles(''), []);
  assert.equal(limpiarTalles(Array.from({ length: MAX_TALLES }, (_, i) => `T${i}`)).length, MAX_TALLES);
  assert.throws(() => limpiarTalles(Array.from({ length: MAX_TALLES + 1 }, (_, i) => `T${i}`)), /máximo es 12/);
  // los repetidos no cuentan para el tope
  assert.equal(limpiarTalles([...Array.from({ length: MAX_TALLES }, (_, i) => `T${i}`), 'T0']).length, MAX_TALLES);
});

test('conTalle: pone SIZE (reemplaza o agrega), saca la lista de talles y no muta la original', () => {
  const base = { titulo: 'Zapas', talles: ['40', '41'], atributos: [{ id: 'SIZE', valor: 'x', opciones: [{ id: '1', nombre: '40' }] }, { id: 'BRAND', valor: 'Adidas' }] };
  const p = conTalle(base, '41');
  assert.equal(p.atributos.filter(a => a.id === 'SIZE').length, 1);
  assert.equal(p.atributos.find(a => a.id === 'SIZE').valor, '41');
  assert.equal(p.atributos.find(a => a.id === 'BRAND').valor, 'Adidas');
  assert.equal(p.talles, undefined);
  assert.equal(base.atributos[0].valor, 'x');
  assert.deepEqual(base.talles, ['40', '41']);
  const sin = conTalle({ titulo: 'Remera', atributos: [{ id: 'BRAND', valor: 'Nike' }] }, 'M');
  assert.deepEqual(sin.atributos.find(a => a.id === 'SIZE').valor, 'M');
  assert.equal(conTalle({ titulo: 'X' }, 'S').atributos[0].valor, 'S');
});

await testA('Worker: varios talles = un ítem por talle (revisar, publicar, un rechazo no frena a los demás, sin revisar no sale nada)', async () => {
  const { default: worker } = await import('./worker.js');
  const zap = contrato.casos.find(x => x.categoria.id === 'MLA109027');
  const llamadas = [];
  const validados = [];
  const creados = [];
  let malos = new Set();       // talles que el validador rechaza
  let rechazaAlCrear = null;   // talle que ML rechaza al POST /items
  let serie = 0;
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    const talleDe = it => it.attributes.find(a => a.id === 'SIZE')?.value_name;
    if (ruta === '/users/me') return r(200, { id: 77, nickname: 'prueba', tags: ['user_product_seller'] });
    if (ruta === '/categories/MLA109027/attributes') return r(200, zap.atributos);
    if (ruta === '/categories/MLA109027') return r(200, zap.categoria);
    if (ruta.startsWith('/sites/MLA/domain_discovery/search')) return r(200, zap.discovery);
    if (ruta === '/catalog/charts/search') return r(200, { charts: [{ id: '426238', type: 'STANDARD', names: { MLA: 'Standard' } }] });
    if (ruta === '/catalog/charts/426238') return r(200, guiaFalsa());
    if (ruta === '/items/validate') {
      const it = JSON.parse(init.body); validados.push(it);
      return malos.has(talleDe(it)) ? r(400, { cause: [{ type: 'error', code: 'item.attribute.invalid', message: `talle ${talleDe(it)} inválido` }] }) : r(200, {});
    }
    if (ruta === '/items') {
      const it = JSON.parse(init.body);
      if (talleDe(it) === rechazaAlCrear) return r(400, { message: 'ML dijo que no', cause: [] });
      creados.push(it); serie++;
      return r(201, { id: `MLA99900${serie}`, permalink: `https://articulo.mercadolibre.com.ar/MLA-99900${serie}`, status: 'active' });
    }
    if (ruta.endsWith('/description')) return r(201, {});
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 77, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo) => {
      const res = await worker.fetch(new Request(`https://w.test${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: res.status, ...(await res.json()) };
    };
    const pub = (talles, extra = {}) => ({ titulo: 'Zapatillas running', categoria: 'MLA109027', precio: 30000, condicion: 'usado', cantidad: 2, tipoPublicacion: 'gold_special',
      envio: 'retiro', descripcion: 'Casi nuevas', talles,
      atributos: [{ id: 'SIZE', valor: '', opciones: [] }, { id: 'GENDER', valor: 'Hombre', opciones: [] }, { id: 'BRAND', valor: 'Adidas', opciones: [] }], ...extra });
    const cuerpo = (talles, extra) => ({ publicacion: pub(talles, extra), fotos: [{ id: 'p1' }] });
    const buscadas = () => llamadas.filter(l => l === 'POST /catalog/charts/search').length;
    const tallesDe = lista => lista.map(it => it.attributes.find(a => a.id === 'SIZE').value_name);

    // 1) revisar 3 talles: un validate por talle, cada uno con su fila, la guía se busca UNA vez
    let r = await llamar('/api/revisar', cuerpo(['40', '41 AR', ' 42 ', '40']));
    assert.equal(r.status, 200);
    assert.equal(r.ok, true);
    assert.equal(validados.length, 3, 'el 40 repetido no cuenta dos veces');
    assert.deepEqual(tallesDe(validados), ['40 AR', '41 AR', '42 AR']);
    assert.deepEqual(validados.map(it => it.attributes.find(a => a.id === 'SIZE_GRID_ROW_ID').value_name), ['426238:1', '426238:2', '426238:3']);
    assert.ok(validados.every(it => it.family_name === 'Zapatillas running' && it.available_quantity === 2));
    assert.equal(buscadas(), 1, 'la guía se busca una sola vez');
    assert.deepEqual(r.porTalle.map(t => [t.talle, t.ok]), [['40', true], ['41 AR', true], ['42', true]]);

    // 2) un talle que no está en la guía: ok false, error «Talle 99: …», y los demás se validan igual
    validados.length = 0;
    r = await llamar('/api/revisar', cuerpo(['41', '99', '42']));
    assert.equal(r.ok, false);
    assert.equal(validados.length, 2, 'el 99 no llega al validador');
    assert.match(r.errores[0], /^Talle 99: El talle «99» no está en la guía de talles/);
    assert.deepEqual(r.porTalle.map(t => t.ok), [true, false, true]);

    // 2b) un talle que el validador rechaza: su error lleva el talle; los demás pasan
    malos = new Set(['42 AR']);
    r = await llamar('/api/revisar', cuerpo(['41', '42']));
    assert.equal(r.ok, false);
    assert.ok(r.errores.some(e => /^Talle 42: .*inválido/.test(e)), r.errores.join(' | '));
    assert.deepEqual(r.porTalle.map(t => t.ok), [true, false]);
    malos = new Set();

    // 3) publicar SIN revisar un talle nuevo: 412 y no sale ninguno (aunque los otros sí estén revisados)
    r = await llamar('/api/revisar', cuerpo(['40', '41'], { precio: 31000 }));
    assert.equal(r.ok, true);
    r = await llamar('/api/publicar', cuerpo(['40', '41', '42'], { precio: 31000 }));   // el 42 a 31000 nunca se revisó
    assert.equal(r.status, 412);
    assert.equal(creados.length, 0, 'si falta revisar uno, no se publica ninguno');

    // 4) revisados todos: salen 3 ítems, uno por talle, con el mismo family_name; id del primero + items
    r = await llamar('/api/revisar', cuerpo(['40', '41', '42']));
    assert.equal(r.ok, true);
    r = await llamar('/api/publicar', cuerpo(['40', '41', '42']));
    assert.equal(r.status, 200);
    assert.equal(creados.length, 3);
    assert.deepEqual(tallesDe(creados), ['40 AR', '41 AR', '42 AR']);
    assert.ok(creados.every(it => it.family_name === 'Zapatillas running'));
    assert.deepEqual(r.items.map(i => [i.talle, i.id]), [['40', 'MLA999001'], ['41', 'MLA999002'], ['42', 'MLA999003']]);
    assert.equal(r.id, 'MLA999001');
    assert.equal(r.permalink, 'https://articulo.mercadolibre.com.ar/MLA-999001');
    assert.deepEqual(r.fallaron, []);
    assert.ok(['MLA999001', 'MLA999002', 'MLA999003'].every(id => llamadas.includes(`POST /items/${id}/description`)));

    // 4b) la revisión se gasta: repetir no crea de nuevo
    r = await llamar('/api/publicar', cuerpo(['40', '41', '42']));
    assert.equal(r.status, 412);
    assert.equal(creados.length, 3);

    // 5) ML rechaza uno al crear: los otros salen y `fallaron` dice cuál y por qué
    creados.length = 0;
    await llamar('/api/revisar', cuerpo(['41', '42']));
    rechazaAlCrear = '41 AR';
    r = await llamar('/api/publicar', cuerpo(['41', '42']));
    assert.equal(r.status, 200);
    assert.deepEqual(r.items.map(i => i.talle), ['42']);
    assert.equal(r.fallaron.length, 1);
    assert.equal(r.fallaron[0].talle, '41');
    assert.match(r.fallaron[0].error, /ML dijo que no/);
    assert.equal(creados.length, 1);

    // 6) si ML rechaza todos: error (no 200) y no queda nada creado
    creados.length = 0;
    await llamar('/api/revisar', cuerpo(['41']));
    r = await llamar('/api/publicar', cuerpo(['41']));
    assert.equal(r.status, 502);
    assert.match(r.error, /No salió ningún talle/);
    rechazaAlCrear = null;

    // 7) sin lista de talles, todo sigue como antes: un solo ítem con el SIZE del formulario
    validados.length = 0;
    r = await llamar('/api/revisar', cuerpo(undefined, { atributos: [{ id: 'SIZE', valor: '41', opciones: [] }, { id: 'GENDER', valor: 'Hombre', opciones: [] }, { id: 'BRAND', valor: 'Adidas', opciones: [] }] }));
    assert.equal(r.ok, true);
    assert.equal(r.porTalle, undefined);
    assert.equal(validados.length, 1);
    // y una lista con 13 talles se rechaza antes de llamar a nadie
    const antes = llamadas.length;
    r = await llamar('/api/revisar', cuerpo(Array.from({ length: 13 }, (_, i) => String(36 + i))));
    assert.equal(r.status, 400);
    assert.match(r.error, /máximo es 12/);
    assert.equal(llamadas.length, antes);

    // jamás se escribe en /catalog/charts
    assert.ok(!llamadas.some(l => /^(POST|PUT|DELETE|PATCH) \/catalog\/charts(?!\/search)/.test(l)));
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

await testA('Worker: editar lo publicado: descripción (PUT, con respaldo a POST) y stock (PUT), y nada más se escribe', async () => {
  const { default: worker } = await import('./worker.js');
  const llamadas = [];
  const cuerpos = [];
  let descripcionExiste = true;
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    if (init.body) cuerpos.push(JSON.parse(init.body));
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (init.method === 'PUT' && ruta.startsWith('/items/MLA123456/description')) return descripcionExiste ? r(200, {}) : r(404, { message: 'no tiene' });
    if (init.method === 'POST' && ruta === '/items/MLA123456/description') return r(201, {});
    if (init.method === 'PUT' && ruta === '/items/MLA123456') return r(200, { id: 'MLA123456', status: 'active', price: 1000, available_quantity: cuerpos.at(-1).available_quantity });
    return r(404, { message: `ruta no simulada: ${init.method || 'GET'} ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 1, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (cuerpo, id = 'MLA123456') => {
      const res = await worker.fetch(new Request(`https://w.test/api/publicaciones/${id}`, { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: res.status, ...(await res.json()) };
    };

    // stock
    let r = await llamar({ accion: 'stock', stock: 7 });
    assert.equal(r.status, 200);
    assert.equal(r.cantidad, 7);
    assert.deepEqual(cuerpos.at(-1), { available_quantity: 7 });
    assert.ok(llamadas.includes('PUT /items/MLA123456'));
    for (const malo of [0, -1, 1.5, 'x', undefined]) {
      const antes = llamadas.length;
      r = await llamar({ accion: 'stock', stock: malo });
      assert.equal(r.status, 400, `stock ${String(malo)}`);
      assert.equal(llamadas.length, antes, 'un stock inválido no llama a MercadoLibre');
    }

    // descripción: existente → PUT; sin descripción previa (404) → POST; vacía → 400 sin llamar
    r = await llamar({ accion: 'descripcion', descripcion: 'Nueva <b>descripción</b> 😀' });
    assert.equal(r.status, 200);
    assert.equal(r.descripcion, 'Nueva descripción');
    assert.deepEqual(cuerpos.at(-1), { plain_text: 'Nueva descripción' });
    assert.ok(llamadas.includes('PUT /items/MLA123456/description?api_version=2'));
    assert.ok(!llamadas.includes('POST /items/MLA123456/description'));
    descripcionExiste = false;
    r = await llamar({ accion: 'descripcion', descripcion: 'Primera descripción' });
    assert.equal(r.status, 200);
    assert.ok(llamadas.includes('POST /items/MLA123456/description'));
    const antes = llamadas.length;
    r = await llamar({ accion: 'descripcion', descripcion: '   ' });
    assert.equal(r.status, 400);
    assert.match(r.error, /Escribí la descripción/);
    assert.equal(llamadas.length, antes);

    // lo que ya existía sigue igual (precio) y no hay otras escrituras
    r = await llamar({ accion: 'precio', precio: 1000 });
    assert.equal(r.status, 200);
    assert.equal(r.precio, 1000);
    assert.ok(llamadas.filter(l => !l.startsWith('GET')).every(l => /^(PUT|POST) \/items\/MLA123456(\/description.*)?$/.test(l)), llamadas.join(' | '));
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

/* ---------- variantes: talle + cantidad y precio propios ---------- */

test('limpiarVariantes: talles sueltos u objetos, sin repetidos, con cantidad y precio solo si vienen', () => {
  assert.deepEqual(limpiarVariantes('40, 41;42'), [{ talle: '40' }, { talle: '41' }, { talle: '42' }]);
  assert.deepEqual(limpiarVariantes([{ talle: '40', cantidad: '3', precio: '28000.4' }, '41', { talle: ' 41 ', cantidad: 9 }, { talle: '42', cantidad: '', precio: null }, { talle: '' }]),
    [{ talle: '40', cantidad: 3, precio: 28000 }, { talle: '41' }, { talle: '42' }], 'el primero de cada talle gana; vacío = común');
  assert.deepEqual(limpiarVariantes(undefined), []);
  for (const malo of [0, -1, 1.5, 'x', 1000000]) assert.throws(() => limpiarVariantes([{ talle: '40', cantidad: malo }]), /cantidad del talle 40/, `cantidad ${malo}`);
  for (const malo of [0, -5, 'abc']) assert.throws(() => limpiarVariantes([{ talle: '40', precio: malo }]), /precio del talle 40/, `precio ${malo}`);
  assert.throws(() => limpiarVariantes(Array.from({ length: MAX_TALLES + 1 }, (_, i) => ({ talle: `T${i}` }))), /máximo es 12/);
});

test('conVariante: pone talle, cantidad y precio solo si la variante los trae, y no muta la original', () => {
  const base = { titulo: 'Zapas', cantidad: 2, precio: 30000, talles: [{ talle: '40' }], atributos: [{ id: 'SIZE', valor: '', opciones: [] }] };
  const a = conVariante(base, { talle: '40', cantidad: 5, precio: 25000 });
  assert.deepEqual([a.cantidad, a.precio, a.atributos[0].valor, a.talles], [5, 25000, '40', undefined]);
  const b = conVariante(base, { talle: '41' });
  assert.deepEqual([b.cantidad, b.precio], [2, 30000]);
  assert.deepEqual([base.cantidad, base.precio, base.atributos[0].valor], [2, 30000, '']);
});

await testA('Worker: cada variante lleva su cantidad y su precio al ítem (revisar y publicar), y una cantidad inválida frena antes de llamar a nadie', async () => {
  const { default: worker } = await import('./worker.js');
  const zap = contrato.casos.find(x => x.categoria.id === 'MLA109027');
  const llamadas = [];
  const validados = [];
  const creados = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return r(200, { id: 77, nickname: 'prueba', tags: ['user_product_seller'] });
    if (ruta === '/categories/MLA109027/attributes') return r(200, zap.atributos);
    if (ruta === '/categories/MLA109027') return r(200, zap.categoria);
    if (ruta.startsWith('/sites/MLA/domain_discovery/search')) return r(200, zap.discovery);
    if (ruta === '/catalog/charts/search') return r(200, { charts: [{ id: '426238', type: 'STANDARD', names: { MLA: 'Standard' } }] });
    if (ruta === '/catalog/charts/426238') return r(200, guiaFalsa());
    if (ruta === '/items/validate') { validados.push(JSON.parse(init.body)); return r(200, {}); }
    if (ruta === '/items') { creados.push(JSON.parse(init.body)); return r(201, { id: `MLA88800${creados.length}`, permalink: 'p', status: 'active' }); }
    if (ruta.endsWith('/description')) return r(201, {});
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 77, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo) => {
      const res = await worker.fetch(new Request(`https://w.test${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: res.status, ...(await res.json()) };
    };
    const variantes = [{ talle: '40', cantidad: 3 }, { talle: '41', precio: 28000 }, '42'];
    const cuerpo = (talles) => ({ fotos: [{ id: 'p1' }], publicacion: { titulo: 'Zapatillas running', categoria: 'MLA109027', precio: 30000, condicion: 'usado', cantidad: 2, tipoPublicacion: 'gold_special',
      envio: 'retiro', descripcion: 'Casi nuevas', talles,
      atributos: [{ id: 'SIZE', valor: '', opciones: [] }, { id: 'GENDER', valor: 'Hombre', opciones: [] }, { id: 'BRAND', valor: 'Adidas', opciones: [] }] } });
    const qp = it => [it.attributes.find(a => a.id === 'SIZE').value_name, it.available_quantity, it.price];

    let r = await llamar('/api/revisar', cuerpo(variantes));
    assert.equal(r.ok, true);
    assert.deepEqual(validados.map(qp), [['40 AR', 3, 30000], ['41 AR', 2, 28000], ['42 AR', 2, 30000]]);
    r = await llamar('/api/publicar', cuerpo(variantes));
    assert.equal(r.status, 200);
    assert.deepEqual(creados.map(qp), [['40 AR', 3, 30000], ['41 AR', 2, 28000], ['42 AR', 2, 30000]]);
    assert.deepEqual(r.items.map(i => i.talle), ['40', '41', '42']);

    // si cambia la cantidad de un talle después de revisar, es otro contenido: no sale
    creados.length = 0;
    r = await llamar('/api/publicar', cuerpo([{ talle: '40', cantidad: 4 }, { talle: '41', precio: 28000 }, '42']));
    assert.equal(r.status, 412);
    assert.equal(creados.length, 0);

    // cantidad inválida: 400 y no se llama a ML
    const antes = llamadas.length;
    r = await llamar('/api/revisar', cuerpo([{ talle: '40', cantidad: 0 }]));
    assert.equal(r.status, 400);
    assert.match(r.error, /cantidad del talle 40/);
    assert.equal(llamadas.length, antes);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

/* ---------- seguimiento de todos los talles ---------- */

test('resumenRegistro / itemsDeRegistro: con varios talles guarda un ítem por talle; con uno solo queda como siempre', () => {
  const uno = resumenRegistro({ id: 'a', estado: 'publicada', ml: { id: 'MLA1', permalink: 'p', items: [{ talle: '40', id: 'MLA1' }] } });
  assert.equal('mlItems' in uno, false, 'un solo ítem no agrega mlItems');
  assert.deepEqual(itemsDeRegistro(uno), [{ talle: null, id: 'MLA1' }]);
  const varios = resumenRegistro({ id: 'b', estado: 'publicada', ml: { id: 'MLA2', items: [{ talle: '40', id: 'MLA2', permalink: 'x' }, { talle: '41', id: 'MLA3' }, { talle: '42' }] } });
  assert.deepEqual(varios.mlItems, [{ talle: '40', id: 'MLA2' }, { talle: '41', id: 'MLA3' }], 'sin id no cuenta');
  assert.deepEqual(itemsDeRegistro(varios), varios.mlItems);
  assert.deepEqual(itemsDeRegistro({ id: 'c', mlId: null }), []);
  assert.deepEqual(itemsDeRegistro(undefined), []);
});

test('juntarSeguimiento: un ítem queda igual; varios suman, toman el estado más vivo, el precio del primero y traen cada talle', () => {
  const porItem = {
    MLA1: { estado: 'activa', vendidas: 1, disponibles: 2, precio: 100, visitas: 5, preguntas: 0 },
    MLA2: { estado: 'vendida', vendidas: 3, disponibles: 0, precio: 900, visitas: 10, preguntas: 1 },
    MLA3: { estado: 'pausada', vendidas: 0, disponibles: 4, precio: 950, visitas: null, preguntas: 2 },
    MLA4: { estado: 'finalizada', vendidas: 0, disponibles: 0, precio: 50, visitas: 1, preguntas: 0 }
  };
  const r = juntarSeguimiento([
    { id: 'a', mlId: 'MLA1', mlItems: null },
    { id: 'b', mlId: 'MLA2', mlItems: [{ talle: '40', id: 'MLA2' }, { talle: '41', id: 'MLA3' }] },
    { id: 'c', mlId: 'MLA9', mlItems: null },                                    // sin datos de ML: sin fila, como antes
    { id: 'd', mlId: 'MLA4', mlItems: [{ talle: 'S', id: 'MLA4' }, { talle: 'M', id: 'MLA8' }] }   // un talle sin datos
  ], porItem);
  assert.deepEqual(r.a, { ...porItem.MLA1, mlId: 'MLA1' }, 'un ítem: exactamente como siempre, sin talles');
  assert.equal(r.c, undefined);
  assert.equal(r.b.estado, 'pausada', 'pausada gana a vendida: todavía hay un talle a la venta');
  assert.equal(r.b.vendidas, 3);
  assert.equal(r.b.disponibles, 4);
  assert.equal(r.b.visitas, 10, 'null cuenta como 0 si hay otro número');
  assert.equal(r.b.preguntas, 3);
  assert.equal(r.b.precio, 900);
  assert.equal(r.b.mlId, 'MLA2');
  assert.deepEqual(r.b.talles.map(t => [t.talle, t.id, t.estado, t.disponibles]), [['40', 'MLA2', 'vendida', 0], ['41', 'MLA3', 'pausada', 4]]);
  assert.deepEqual(r.d.talles.map(t => t.talle), ['S'], 'el talle sin datos no aparece');
  // todos cerrados: vendida antes que finalizada; todo en null queda en null
  const cerr = juntarSeguimiento([{ id: 'x', mlId: 'A1', mlItems: [{ talle: '1', id: 'A1' }, { talle: '2', id: 'A2' }] }],
    { A1: { estado: 'finalizada', vendidas: 0, disponibles: null, precio: 1, visitas: null, preguntas: null }, A2: { estado: 'vendida', vendidas: 1, disponibles: null, precio: 1, visitas: null, preguntas: null } });
  assert.equal(cerr.x.estado, 'vendida');
  assert.equal(cerr.x.disponibles, null);
  assert.equal(cerr.x.visitas, null);
  assert.equal(cerr.x.preguntas, null);
});

await testA('Worker: el seguimiento y las preguntas cubren cada talle y no pasan de 30 ítems con visitas', async () => {
  const { default: worker } = await import('./worker.js');
  const llamadas = [];
  const fetchOriginal = globalThis.fetch;
  const muchos = Array.from({ length: 12 }, (_, i) => ({ talle: String(36 + i), id: `MLA5${String(i).padStart(2, '0')}` }));
  const todos = ['MLA1', 'MLA2', 'MLA3', ...muchos.map(m => m.id)];
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return r(200, { id: 77, nickname: 'prueba' });
    if (ruta.startsWith('/items?ids=')) return r(200, ruta.split('ids=')[1].split('&')[0].split(',').map(id => ({ code: 200, body:
      { id, status: id === 'MLA3' ? 'paused' : 'active', sold_quantity: id === 'MLA2' ? 2 : 0, available_quantity: 3, price: 1000 } })));
    if (ruta.startsWith('/visits/items')) { const id = ruta.split('ids=')[1]; return r(200, { [id]: 4 }); }
    if (ruta.startsWith('/my/received_questions/search')) return r(200, { questions: [{ id: 10, item_id: 'MLA3', text: '¿Tenés el 41?', date_created: 'x' }, { id: 11, item_id: 'MLA1', text: 'Hola', date_created: 'y' }] });
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 77, vence: Date.now() + 3600e3 }));
    const indice = [
      { id: 'a', estado: 'publicada', mlId: 'MLA1', titulo: 'Uno', actualizado: '2026-11-14T10:00:00Z' },
      { id: 'b', estado: 'publicada', mlId: 'MLA2', titulo: 'Zapas', actualizado: '2026-11-14T11:00:00Z', mlItems: [{ talle: '40', id: 'MLA2' }, { talle: '41', id: 'MLA3' }] },
      { id: 'c', estado: 'publicada', mlId: muchos[0].id, titulo: 'Doce talles', actualizado: '2026-11-14T12:00:00Z', mlItems: muchos }
    ];
    await kv.put('regs', JSON.stringify(indice));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const pedir = async ruta => {
      const res = await worker.fetch(new Request(`https://w.test${ruta}`, { method: 'GET', headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto' } }), env);
      return { status: res.status, ...(await res.json()) };
    };

    const s = await pedir('/api/seguimiento?forzar=1');
    assert.equal(s.status, 200);
    assert.equal(s.registros.a.mlId, 'MLA1');
    assert.equal(s.registros.a.talles, undefined, 'el de un ítem no cambia');
    assert.equal(s.registros.b.estado, 'activa');
    assert.equal(s.registros.b.vendidas, 2);
    assert.equal(s.registros.b.disponibles, 6);
    assert.equal(s.registros.b.visitas, 8);
    assert.equal(s.registros.b.preguntas, 1, 'la pregunta del talle 41 cuenta en su registro');
    assert.deepEqual(s.registros.b.talles.map(t => [t.talle, t.estado]), [['40', 'activa'], ['41', 'pausada']]);
    assert.equal(s.registros.c.talles.length, 12);
    // se consultaron los ítems de todos los talles (una sola vez cada uno) y las visitas no pasan de 30
    const idsPedidos = llamadas.filter(l => l.startsWith('GET /items?ids=')).flatMap(l => l.split('ids=')[1].split('&')[0].split(','));
    assert.deepEqual([...new Set(idsPedidos)].sort(), [...todos].sort());
    assert.equal(idsPedidos.length, todos.length);
    const visitasPedidas = llamadas.filter(l => l.startsWith('GET /visits/items'));
    assert.equal(visitasPedidas.length, todos.length, `${todos.length} ítems < 30: todos tienen visitas`);

    // las preguntas llevan al registro del talle, sea cual sea
    const p = await pedir('/api/preguntas');
    assert.equal(p.status, 200);
    assert.equal(p.preguntas.find(q => q.mlId === 'MLA3').registroId, 'b');
    assert.equal(p.preguntas.find(q => q.mlId === 'MLA1').registroId, 'a');
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

await testA('Worker: con más de 30 ítems publicados, las visitas se piden solo para los primeros 30 (límite de pedidos)', async () => {
  const { default: worker } = await import('./worker.js');
  const visitas = [];
  const fetchOriginal = globalThis.fetch;
  const ids = Array.from({ length: 40 }, (_, i) => `MLA7${String(i).padStart(2, '0')}`);
  globalThis.fetch = async (url) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return r(200, { id: 77, nickname: 'prueba' });
    if (ruta.startsWith('/items?ids=')) return r(200, ruta.split('ids=')[1].split('&')[0].split(',').map(id => ({ code: 200, body: { id, status: 'active', sold_quantity: 0, available_quantity: 1, price: 1 } })));
    if (ruta.startsWith('/visits/items')) { visitas.push(ruta); return r(200, { [ruta.split('ids=')[1]]: 1 }); }
    if (ruta.startsWith('/my/received_questions/search')) return r(200, { questions: [] });
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 77, vence: Date.now() + 3600e3 }));
    await kv.put('regs', JSON.stringify([{ id: 'z', estado: 'publicada', mlId: ids[0], titulo: 'Muchos', actualizado: '2026-11-14T12:00:00Z', mlItems: ids.slice(0, 12).map((id, i) => ({ talle: String(i), id })) },
      ...ids.slice(12).map((id, i) => ({ id: `r${i}`, estado: 'publicada', mlId: id, titulo: `P${i}`, actualizado: '2026-11-14T10:00:00Z' }))]));
    const res = await worker.fetch(new Request('https://w.test/api/seguimiento?forzar=1', { headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto' } }), { KV: kv, APP_SECRET: 'secreto' });
    assert.equal(res.status, 200);
    assert.equal(visitas.length, 30);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

/* ---------- cola persistente (front) ---------- */

test('cola persistente: colaParaGuardar / colaRestaurada, ida y vuelta, y descarta lo inválido sin romper', () => {
  const foto = n => ({ dataUrl: `data:image/jpeg;base64,AAA${n}`, extra: 'no se guarda' });
  const cola = [
    { numero: 1, thumb: 't1', estado: 'pendiente', fotos: [foto(1), foto(2)] },
    { numero: 2, thumb: 't2', estado: 'armando', fotos: [foto(3)] },
    { numero: 3, thumb: 't3', estado: 'error', error: 'No se pudo armar: x', fotos: [foto(4)] },
    { numero: 4, thumb: 't4', estado: 'lista', id: 'reg4', titulo: 'Taladro', visto: true, fotos: [foto(5)] }
  ];
  const g = front.colaParaGuardar(cola);
  assert.deepEqual(g.map(x => x.estado), ['pendiente', 'pendiente', 'error', 'lista'], 'armando vuelve a pendiente');
  assert.equal(g[3].fotos, undefined, 'la lista no guarda fotos (ya están en su borrador)');
  assert.deepEqual(g[0].fotos, [{ dataUrl: 'data:image/jpeg;base64,AAA1' }, { dataUrl: 'data:image/jpeg;base64,AAA2' }], 'solo dataUrl');
  assert.equal(cola[1].estado, 'armando', 'no muta la cola original');
  const r = front.colaRestaurada(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(r.map(x => [x.numero, x.estado]), [[1, 'pendiente'], [2, 'pendiente'], [3, 'error'], [4, 'lista']]);
  assert.equal(r[0].fotos.length, 2);
  assert.equal(r[2].error, 'No se pudo armar: x');
  assert.deepEqual([r[3].id, r[3].titulo, r[3].visto, r[3].fotos], ['reg4', 'Taladro', true, []]);
  assert.deepEqual(front.colaRestaurada(null), []);
  assert.deepEqual(front.colaRestaurada('x'), []);
  const raro = front.colaRestaurada([null, 5, { estado: 'armando', numero: 1, fotos: [{ dataUrl: 'data:image/png;base64,A' }] }, { estado: 'pendiente', numero: 'x', fotos: [] },
    { estado: 'pendiente', numero: 2, fotos: [] }, { estado: 'pendiente', numero: 3, fotos: [{ dataUrl: 'http://otra' }, { dataUrl: 42 }] },
    { estado: 'lista', numero: 4 }, { estado: 'pendiente', numero: 5, fotos: [{ dataUrl: 'data:image/png;base64,B' }], thumb: 7 }]);
  assert.deepEqual(raro.map(x => x.numero), [5]);
  assert.equal(raro[0].thumb, '');
  const muchas = Array.from({ length: 15 }, (_, i) => ({ numero: i + 1, estado: 'pendiente', fotos: [{ dataUrl: 'data:image/png;base64,A' }] }));
  assert.equal(front.colaRestaurada(muchas).length, 10);
  assert.equal(front.colaRestaurada(muchas, 3).length, 3);
  assert.equal(front.colaParaGuardar(muchas, 4).length, 4);
  assert.deepEqual(front.colaParaGuardar(null), []);
});

test('colaRestaurada: cada validación defensiva descarta o corrige lo que no tiene la forma esperada (un caso por regla)', () => {
  const FOTO = { dataUrl: 'data:image/png;base64,A' };
  const valida = (extra = {}) => ({ numero: 1, estado: 'pendiente', fotos: [FOTO], ...extra });
  const restaurar = g => front.colaRestaurada([g]);
  assert.equal(restaurar(valida()).length, 1, 'la base es válida');

  // lo que no es un array no se recorre (un objeto con forma de lista tampoco)
  for (const x of [undefined, null, 0, 'x', {}, { 0: valida(), length: 1 }, new Set([valida()])]) assert.deepEqual(front.colaRestaurada(x), [], String(JSON.stringify(x)));
  // un elemento nulo o suelto no rompe y se salta; los buenos de alrededor se conservan
  assert.deepEqual(front.colaRestaurada([valida({ numero: 1 }), null, undefined, 0, 'x', valida({ numero: 2 })]).map(c => c.numero), [1, 2]);

  // el estado tiene que ser uno de los tres conocidos
  for (const estado of ['armando', 'listo', 'Pendiente', '', undefined, null, 7]) assert.equal(restaurar(valida({ estado })).length, 0, `estado ${estado}`);
  for (const estado of ['pendiente', 'error']) assert.equal(restaurar(valida({ estado })).length, 1, `estado ${estado}`);
  assert.equal(restaurar({ numero: 1, estado: 'lista', id: 'r1' }).length, 1);

  // el número tiene que ser entero (el cero y los negativos son enteros)
  for (const numero of [1.5, '1', NaN, Infinity, undefined, null, true]) assert.equal(restaurar(valida({ numero })).length, 0, `numero ${numero}`);
  for (const numero of [0, -3, 7]) assert.equal(restaurar(valida({ numero }))[0]?.numero, numero, `numero ${numero}`);

  // la miniatura: solo si es texto, y en la lista también
  assert.equal(restaurar(valida({ thumb: 't' }))[0].thumb, 't');
  for (const thumb of [7, {}, null, undefined, ['t']]) {
    assert.equal(restaurar(valida({ thumb }))[0].thumb, '', `thumb ${JSON.stringify(thumb)} en pendiente`);
    assert.equal(restaurar({ numero: 1, estado: 'lista', id: 'r1', thumb })[0].thumb, '', `thumb ${JSON.stringify(thumb)} en lista`);
  }
  assert.equal(restaurar({ numero: 1, estado: 'lista', id: 'r1', thumb: 't9' })[0].thumb, 't9');

  // la lista exige un id de texto no vacío; el título solo si es texto; "visto" se vuelve booleano; nunca trae fotos
  for (const id of ['', 5, null, undefined, {}, ['r1']]) assert.equal(restaurar({ numero: 1, estado: 'lista', id }).length, 0, `id ${JSON.stringify(id)}`);
  const lista = restaurar({ numero: 1, estado: 'lista', id: 'r1', titulo: 'Taladro', visto: 'sí' })[0];
  assert.deepEqual([lista.titulo, lista.visto], ['Taladro', true]);
  for (const titulo of [5, {}, null, undefined, ['x']]) assert.equal(restaurar({ numero: 1, estado: 'lista', id: 'r1', titulo })[0].titulo, '', `titulo ${JSON.stringify(titulo)}`);
  for (const visto of [0, '', null, undefined, false]) assert.strictEqual(restaurar({ numero: 1, estado: 'lista', id: 'r1', visto })[0].visto, false, `visto ${visto}`);
  for (const visto of [1, true, 'x']) assert.strictEqual(restaurar({ numero: 1, estado: 'lista', id: 'r1', visto })[0].visto, true, `visto ${visto}`);
  // una lista que trae fotos válidas entra UNA sola vez y sin fotos (no se cuela como pendiente)
  const conFotos = front.colaRestaurada([{ numero: 1, estado: 'lista', id: 'r1', fotos: [FOTO, FOTO] }]);
  assert.equal(conFotos.length, 1);
  assert.deepEqual([conFotos[0].estado, conFotos[0].fotos], ['lista', []]);

  // las fotos: tienen que ser una lista, de data:image/ al principio y solo con dataUrl; sin ninguna válida se descarta el ítem
  for (const fotos of ['x', {}, 5, null, undefined, [], [null], [{}], [{ dataUrl: 5 }], [{ dataUrl: 'http://x' }], [{ dataUrl: 'data:text/html;base64,A' }], [{ dataUrl: 'xdata:image/png;base64,A' }], [{ dataUrl: ' data:image/png;base64,A' }]])
    assert.equal(restaurar(valida({ fotos })).length, 0, `fotos ${JSON.stringify(fotos)}`);
  const mezcla = restaurar(valida({ fotos: [null, { dataUrl: 'http://x' }, { dataUrl: 'data:image/jpeg;base64,B', basura: 1 }, 7, FOTO] }))[0];
  assert.deepEqual(mezcla.fotos, [{ dataUrl: 'data:image/jpeg;base64,B' }, FOTO], 'quedan solo las válidas y sin campos de más');

  // el error: solo en estado "error" y solo si es texto
  assert.equal(restaurar(valida({ estado: 'error', error: 'falló' }))[0].error, 'falló');
  for (const error of [5, {}, null, undefined, ['x']]) assert.equal(restaurar(valida({ estado: 'error', error }))[0].error, '', `error ${JSON.stringify(error)}`);
  assert.equal(restaurar(valida({ estado: 'pendiente', error: 'viejo' }))[0].error, '', 'un pendiente no arrastra el error');

  // el tope cuenta lo que entra, no lo que se descarta
  const mezclaTope = [null, valida({ numero: 1 }), { estado: 'x' }, valida({ numero: 2 }), valida({ numero: 3 }), valida({ numero: 4 })];
  assert.deepEqual(front.colaRestaurada(mezclaTope, 3).map(c => c.numero), [1, 2, 3]);
  assert.deepEqual(front.colaRestaurada(mezclaTope, 1).map(c => c.numero), [1]);
  assert.deepEqual(front.colaRestaurada(mezclaTope, 0), []);
});

/* ---------- escáner de código de barras: formatos que se piden ---------- */

test('escáner: solo se piden formatos que gtinValidoApp valida (UPC-E queda afuera) y el escáner usa esa lista', () => {
  const todos = ['ean_13', 'ean_8', 'upc_a'];
  assert.deepEqual(front.formatosDeEscaner(null), todos);
  assert.deepEqual(front.formatosDeEscaner(undefined), todos);
  assert.deepEqual(front.formatosDeEscaner(['qr_code', 'ean_13', 'upc_e', 'upc_a']), ['ean_13', 'upc_a'], 'upc_e no se pide aunque el navegador lo sepa');
  assert.deepEqual(front.formatosDeEscaner(['upc_e', 'qr_code']), [], 'sin formatos válidos no se pide ninguno');
  assert.deepEqual(front.formatosDeEscaner([]), []);
  // por qué: un UPC-E llega como 8 dígitos y como GTIN-8 pasa solo por casualidad (58 %); este (04252614 = el UPC-A 042100005264) es del 42 % que no pasa y se perdería sin avisar
  assert.equal(front.gtinValidoApp('042100005264'), true);
  assert.equal(front.gtinValidoApp('04252614'), false);
  assert.equal(front.gtinDeLectura('04252614'), '', 'la lectura se descartaría sin avisar');
  assert.deepEqual(front.acumularLectura(front.acumularLectura(null, '04252614'), '04252614'), { ultimo: '', veces: 0, listo: '' });
  // cada formato que sí se pide produce un código que gtinValidoApp acepta
  const ejemplo = { ean_13: '7790895000997', ean_8: '96385074', upc_a: '036000291452' };
  for (const f of todos) assert.equal(front.gtinValidoApp(ejemplo[f]), true, f);
  // y el escáner de la app arma sus formatos con esa función, sin una lista propia con upc_e
  assert.match(fuenteApp, /const formats = formatosDeEscaner\(sabe\);/);
  assert.doesNotMatch(fuenteApp, /\[[^\]]*'upc_e'[^\]]*\]/, "ninguna lista del front pide 'upc_e'");
});

/* ---------- panel de la publicación: el cambio va a todos los talles ---------- */

test('idsDeAlcance: todos los talles por defecto, uno solo si se lo elige, y un valor raro nunca aplica a la mitad', () => {
  const items = [{ id: 'MLA1', talle: '40' }, { id: 'MLA2', talle: '41' }, { id: 'MLA3', talle: '42' }];
  const todos = ['MLA1', 'MLA2', 'MLA3'];
  for (const alcance of ['todos', undefined, null, '', 0, 'MLA9', 'otro', {}, ['MLA2']]) assert.deepEqual(front.idsDeAlcance(items, alcance, 'MLA1'), todos, `alcance ${JSON.stringify(alcance)}`);
  assert.deepEqual(front.idsDeAlcance(items, 'MLA2', 'MLA1'), ['MLA2']);
  assert.deepEqual(front.idsDeAlcance(items, 'MLA3', 'MLA1'), ['MLA3']);
  // sin repetidos y sin ítems sin id
  assert.deepEqual(front.idsDeAlcance([{ id: 'MLA1' }, { id: 'MLA1' }, { talle: '9' }, null, { id: '' }, { id: 5 }, { id: 'MLA2' }], 'todos', 'X'), ['MLA1', 'MLA2']);
  // una sola publicación (sin ítems): el id de siempre
  for (const sinItems of [[], null, undefined, 'x', [{}], [null]]) assert.deepEqual(front.idsDeAlcance(sinItems, 'todos', 'MLA7'), ['MLA7']);
  assert.deepEqual(front.idsDeAlcance([], 'todos', ''), []);
  assert.deepEqual(front.idsDeAlcance(undefined, undefined, undefined), []);
  assert.deepEqual(front.idsDeAlcance([], 'MLA7', 'MLA7'), ['MLA7']);
});

await testA('aplicarEnCadaItem: uno por uno, sin cortar si uno falla, y dice cuál falló', async () => {
  const orden = [];
  let simultaneas = 0, maxSimultaneas = 0;
  const llamar = async id => {
    simultaneas++; maxSimultaneas = Math.max(maxSimultaneas, simultaneas);
    orden.push(`entra ${id}`);
    await new Promise(r => setTimeout(r, 5));
    orden.push(`sale ${id}`);
    simultaneas--;
    if (id === 'MLA2') throw new Error('ML rechazó el cambio');
    if (id === 'MLA3') throw 'sin mensaje';
    return { id, ok: true };
  };
  const r = await front.aplicarEnCadaItem(['MLA1', 'MLA2', 'MLA3', 'MLA4'], { MLA2: 'Talle 41', MLA3: 'Talle 42 · Rojo' }, llamar);
  assert.deepEqual(r.hechos, [{ id: 'MLA1', res: { id: 'MLA1', ok: true } }, { id: 'MLA4', res: { id: 'MLA4', ok: true } }], 'siguió con MLA4 después de los fallos');
  assert.deepEqual(r.fallos, [{ id: 'MLA2', rotulo: 'Talle 41', error: 'ML rechazó el cambio' }, { id: 'MLA3', rotulo: 'Talle 42 · Rojo', error: 'Error desconocido' }]);
  assert.equal(maxSimultaneas, 1, 'de a uno: nunca dos pedidos a la vez');
  assert.deepEqual(orden, ['entra MLA1', 'sale MLA1', 'entra MLA2', 'sale MLA2', 'entra MLA3', 'sale MLA3', 'entra MLA4', 'sale MLA4'], 'en el orden dado');
  // sin rótulo conocido, el id; sin ids, nada
  const sinRotulo = await front.aplicarEnCadaItem(['MLA9'], undefined, async () => { throw new Error('x'); });
  assert.deepEqual(sinRotulo.fallos, [{ id: 'MLA9', rotulo: 'MLA9', error: 'x' }]);
  assert.deepEqual(await front.aplicarEnCadaItem([], {}, async () => { throw new Error('no se llama'); }), { hechos: [], fallos: [] });
});

test('textoResultado: nunca dice "listo" si quedaron talles sin cambiar, y dice en cuántos se aplicó', () => {
  const f = (rotulo, error) => ({ id: rotulo, rotulo, error });
  // una sola publicación: los mismos textos de siempre
  assert.equal(front.textoResultado('precio', 1, []), 'Precio cambiado.');
  assert.equal(front.textoResultado('stock', 1, []), 'Stock cambiado.');
  assert.equal(front.textoResultado('descripcion', 1, []), 'Descripción cambiada.');
  assert.equal(front.textoResultado('pausar', 1, []), 'Publicación pausada.');
  assert.equal(front.textoResultado('reactivar', 1, []), 'Publicación activa de nuevo.');
  assert.equal(front.textoResultado('vendida', 1, []), 'Marcada como vendida: la publicación quedó cerrada.');
  assert.equal(front.textoResultado('precio', 1, [f('x', 'El precio es inválido')]), 'El precio es inválido', 'un solo fallo: el error tal cual');
  // varios talles, todo bien: se dice que fue en todos
  assert.equal(front.textoResultado('descripcion', 4, []), 'Descripción cambiada en los 4 talles.');
  assert.equal(front.textoResultado('vendida', 3, []), 'Marcada como vendida en los 3 talles.');
  // varios talles, algunos fallaron: cuántos sí, cuáles no y que esos quedaron como estaban
  assert.equal(front.textoResultado('descripcion', 4, [f('Talle 41', 'ML rechazó'), f('Talle 42', 'sin conexión')]),
    'Descripción cambiada en 2 de 4 talles. No se pudo en: Talle 41 (ML rechazó); Talle 42 (sin conexión). Esos quedaron como estaban.');
  assert.equal(front.textoResultado('precio', 3, [f('Talle 40', 'x')]), 'Precio cambiado en 2 de 3 talles. No se pudo en: Talle 40 (x). Esos quedaron como estaban.');
  // varios talles, ninguno anduvo: no hay "cambiado" por ningún lado
  const ninguno = front.textoResultado('stock', 2, [f('A', 'x'), f('B', 'y')]);
  assert.equal(ninguno, 'No se pudo en ningún talle: A (x); B (y).');
  assert.ok(!/cambiado/i.test(ninguno));
  assert.equal(front.textoResultado('inventada', 1, []), 'Listo.');
});

/* ---------- panel de la publicación: el código REAL de panel.js con un DOM de mentira ---------- */

const { crearPanelPublicacion } = createRequire(import.meta.url)('../panel.js');
const CartelVY = createRequire(import.meta.url)('../cartel.js');
const tick = () => new Promise(r => setTimeout(r, 0));

/**
 * Monta el panel real con: un DOM mínimo (el select se comporta como uno de verdad: al reemplazar las opciones elige la primera,
 * y asignar un valor que no existe lo vacía), una API falsa que anota cada llamada (y puede fallar o quedarse esperando por ítem),
 * y un reloj controlable. Devuelve todo lo que hace falta para mirar qué pasó.
 */
function montarPanel({ fichas = {}, fichaCaida = false, fallan = [], seguimientoNuevo = () => ({}), responde = () => null, preguntas = [] } = {}) {
  const elementos = new Map();
  class Select {
    constructor() { this.opciones = []; this._v = ''; }
    get value() { return this._v; }
    set value(v) { this._v = this.opciones.some(o => o.value === v) ? v : (this.opciones[0]?.value ?? ''); }
    replaceChildren(...o) { this.opciones = o; this._v = o[0]?.value ?? ''; }
  }
  const botones = [{ disabled: false }, { disabled: false }, { disabled: false }];
  const pagina = { append(x) { x.parentNode = pagina; } };
  const observadores = [];  // a quién se le avisa cuando el diálogo se abre o se cierra (como un MutationObserver)
  class Observador { constructor(cb) { this.cb = cb; } observe() { observadores.push(this.cb); } }
  const cambioOpen = e => observadores.forEach(cb => cb([{ target: e }]));
  const donde = [];        // dónde estaba el cartel cuando salió cada aviso
  const $ = id => {
    if (!elementos.has(id)) {
      const e = id === 'pub-alcance' ? new Select() : { value: '', textContent: '', hidden: false, disabled: false, href: '', focus() {}, replaceChildren() {} };
      if (id === 'pub') Object.assign(e, { open: false, querySelectorAll: () => botones, append(x) { x.parentNode = e; },
        showModal() { if (!this.open) { this.open = true; cambioOpen(this); } },
        close() { if (this.open) { this.open = false; cambioOpen(this); } },
        cerrar() { this.close(); } });
      if (id === 'toast') e.parentNode = pagina;
      if (id === 'pub-vendida') e.textContent = 'Marcar vendida';
      elementos.set(id, e);
    }
    return elementos.get(id);
  };
  const llamadas = [];
  const toasts = [];
  const puertas = new Map();
  const historialVista = { registros: [], seguimiento: {} };
  const reloj = { t: 100000 };
  const pub = { reg: null, seg: null, preguntas: [], ficha: null, items: [], ocupado: false };
  const servidor = { preguntas };    // lo que MercadoLibre tiene sin responder (de todas las publicaciones)
  const preguntasEnVuelo = [];       // los pedidos que se quedaron esperando (con retenerPreguntas), en el orden en que salieron
  let retienePreguntas = false;
  const dibujadas = [];              // los ids de lo que se dibujó en la lista de preguntas, cada vez
  const pedirPreguntas = () => retienePreguntas
    ? new Promise((ok, mal) => preguntasEnVuelo.push({ llega: () => ok({ preguntas: servidor.preguntas }), cae: mensaje => mal(new Error(mensaje)) }))
    : Promise.resolve({ preguntas: servidor.preguntas });
  const respuestaDe = (accion, cuerpo, id) => accion === 'precio' ? { estado: 'activa', precio: cuerpo.precio, cantidad: 5 }
    : accion === 'stock' ? { estado: 'activa', precio: 1000, cantidad: cuerpo.stock }
    : accion === 'descripcion' ? { descripcion: cuerpo.descripcion.trim() }
    : { estado: accion === 'pausar' ? 'pausada' : accion === 'reactivar' ? 'activa' : 'vendida', precio: 1000, cantidad: 5 };
  const api = async (ruta, cuerpo, metodo) => {
    if (ruta === '/api/preguntas') return pedirPreguntas();   // no figura en `llamadas`: no cambia lo que miran los demás tests
    llamadas.push({ ruta, metodo: metodo || (cuerpo ? 'POST' : 'GET'), cuerpo });
    let m;
    if ((m = /^\/api\/registros\/([^/]+)$/.exec(ruta))) {
      if (cuerpo) return { ok: true };
      await puertas.get(`ficha:${m[1]}`)?.promesa;
      if (fichaCaida) throw new Error('sin red');
      return fichas[decodeURIComponent(m[1])];
    }
    if ((m = /^\/api\/publicaciones\/(.+)$/.exec(ruta))) {
      await puertas.get(m[1])?.promesa;
      if (fallan.includes(m[1])) throw new Error('ML rechazó el cambio');
      return responde(cuerpo.accion, cuerpo, m[1]) || respuestaDe(cuerpo.accion, cuerpo, m[1]);
    }
    throw new Error(`ruta no simulada ${ruta}`);
  };
  CartelVY.crearCartel({ cartel: $('toast'), dialogos: [$('pub')], Observador });
  const panel = crearPanelPublicacion({
    pub, $, api, toast: t => { toasts.push(t); donde.push($('toast').parentNode); }, miles: n => (Number(n) > 0 ? String(n) : ''),
    ESTADOS: { activa: 'Activa', pausada: 'Pausada', publicada: 'Publicada', vendida: 'Vendida', finalizada: 'Finalizada', en_revision: 'En revisión' },
    historialVista, cargarSeguimiento: async (_registros, _forzar) => { llamadas.push({ ruta: 'cargarSeguimiento' }); Object.assign(historialVista.seguimiento, seguimientoNuevo(historialVista)); },
    dibujarTalles: (_lista, items) => { llamadas.push({ ruta: 'dibujarTalles', n: items.length }); },
    dibujarHistorial: () => { llamadas.push({ ruta: 'dibujarHistorial' }); },
    dibujarPreguntas: () => { dibujadas.push(pub.preguntas.map(q => q.id)); },
    rotuloDe: v => [v.talle, v.color].filter(Boolean).join(' · '),
    opcion: (texto, valor) => ({ text: texto, value: valor }),
    idsDeAlcance: front.idsDeAlcance, aplicarEnCadaItem: front.aplicarEnCadaItem, textoResultado: front.textoResultado,
    parsearMonto: front.parsearMonto,
    ahora: () => reloj.t
  });
  const retener = id => { let soltar; const promesa = new Promise(r => { soltar = r; }); puertas.set(id, { promesa, soltar }); return soltar; };
  const puts = () => llamadas.filter(l => /^\/api\/publicaciones\//.test(l.ruta ?? ''));
  const borradores = () => llamadas.filter(l => l.metodo === 'PUT' && /^\/api\/registros\//.test(l.ruta ?? ''));
  return { panel, pub, $, llamadas, toasts, historialVista, reloj, botones, retener, puts, ids: () => puts().map(l => l.ruta.split('/').pop()),
    borradores, pagina, donde, servidor, dibujadas, preguntasEnVuelo, retenerPreguntas: () => { retienePreguntas = true; } };
}
/** Un registro con varios talles: lo que trae el historial (r), su seguimiento (seg) y su ficha completa. */
const talles3 = [{ id: 'MLA1', talle: '40' }, { id: 'MLA2', talle: '41' }, { id: 'MLA3', talle: '42' }];
const regA = { id: 'A', titulo: 'Zapas A', mlId: 'MLA1', precio: 1000, permalink: 'https://ml/a' };
const segA = (estados = ['activa', 'activa', 'activa']) => ({ mlId: 'MLA1', estado: 'activa', precio: 1000, talles: talles3.map((t, i) => ({ ...t, estado: estados[i], disponibles: 5 })) });
const fichaA = () => ({ id: 'A', publicacion: { titulo: 'Zapas A', descripcion: 'vieja A' }, ml: { items: talles3.map(t => ({ ...t })) } });
const regB = { id: 'B', titulo: 'Taladro B', mlId: 'MLB1', precio: 777, permalink: 'https://ml/b' };
const fichaB = () => ({ id: 'B', publicacion: { titulo: 'Taladro B', descripcion: 'desc B' }, ml: { items: [{ id: 'MLB1' }] } });
async function abrirCon(m, r, seg) { if (seg) m.historialVista.seguimiento[r.id] = seg; await m.panel.abrir(r); await tick(); }

await testA('panel: cada acción va a TODOS los talles por defecto y al elegido si se lo elige (una llamada por talle, con su acción y su dato)', async () => {
  const casos = [['precio', { precio: 4500 }], ['stock', { stock: 7 }], ['descripcion', { descripcion: 'nueva' }], ['pausar', {}], ['reactivar', {}], ['vendida', {}]];
  for (const [accion, datos] of casos) {
    const m = montarPanel({ fichas: { A: fichaA() } });
    await abrirCon(m, regA, segA());
    assert.equal(m.$('pub-alcance').value, 'todos');
    await m.panel.accion(accion, datos);
    assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3'], `${accion}: los 3 talles, en orden`);
    assert.ok(m.puts().every(l => l.cuerpo.accion === accion && Object.entries(datos).every(([k, v]) => l.cuerpo[k] === v)), `${accion}: misma acción y dato en cada uno`);
    assert.match(m.toasts.at(-1), /en los 3 talles\.$/, `${accion}: el aviso dice en cuántos`);
    // y elegido uno solo: solo ese
    const u = montarPanel({ fichas: { A: fichaA() } });
    await abrirCon(u, regA, segA());
    u.$('pub-alcance').value = 'MLA2';
    await u.panel.accion(accion, datos);
    assert.deepEqual(u.ids(), ['MLA2'], `${accion}: solo el elegido`);
    assert.equal(u.puts()[0].cuerpo.accion, accion);
    assert.doesNotMatch(u.toasts.at(-1), /talles/, `${accion}: con uno solo el aviso es el de siempre`);
  }
});

await testA('panel: un talle que falla no frena a los demás, el aviso dice cuál, y los botones vuelven a estar disponibles', async () => {
  const m = montarPanel({ fichas: { A: fichaA() }, fallan: ['MLA2'] });
  await abrirCon(m, regA, segA());
  await m.panel.accion('precio', { precio: 900 });
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3'], 'siguió con MLA3 después del fallo');
  assert.equal(m.toasts.at(-1), 'Precio cambiado en 2 de 3 talles. No se pudo en: 41 (ML rechazó el cambio). Esos quedaron como estaban.');
  assert.ok(m.botones.every(b => b.disabled === false), 'los botones se liberan aunque haya fallado uno');
  assert.equal(m.pub.ocupado, false);
  // todos fallan: ningún "cambiado" y sin recargar el seguimiento
  const n = montarPanel({ fichas: { A: fichaA() }, fallan: ['MLA1', 'MLA2', 'MLA3'] });
  await abrirCon(n, regA, segA());
  await n.panel.accion('stock', { stock: 3 });
  assert.match(n.toasts.at(-1), /^No se pudo en ningún talle: /);
  assert.ok(!n.llamadas.some(l => l.ruta === 'cargarSeguimiento'), 'sin cambios no se recarga nada');
  assert.ok(n.botones.every(b => b.disabled === false));
});

await testA('panel: mientras corre un cambio los botones quedan bloqueados y un segundo cambio no arranca', async () => {
  const m = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(m, regA, segA());
  const soltar = m.retener('MLA1');
  const primero = m.panel.accion('precio', { precio: 500 });
  await tick();
  assert.equal(m.pub.ocupado, true);
  assert.ok(m.botones.every(b => b.disabled === true), 'bloqueados mientras corre');
  await m.panel.accion('stock', { stock: 9 });   // otro toque mientras tanto
  assert.equal(m.toasts.at(-1), 'Esperá a que termine el cambio anterior.');
  assert.ok(m.puts().every(l => l.cuerpo.accion === 'precio'), 'el segundo no mandó nada');
  soltar();
  await primero;
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3']);
  assert.equal(m.pub.ocupado, false);
  assert.ok(m.botones.every(b => b.disabled === false));
});

await testA('panel: Esc con un cambio en marcha se frena (y avisa); sin cambio en marcha el diálogo se cierra como siempre', async () => {
  const m = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(m, regA, segA());
  const libre = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  m.panel.alCancelar(libre);
  assert.equal(libre.defaultPrevented, false, 'libre: Esc cierra');
  const soltar = m.retener('MLA2');
  const corriendo = m.panel.accion('pausar');
  await tick();
  const ocupado = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  m.panel.alCancelar(ocupado);
  assert.equal(ocupado.defaultPrevented, true, 'ocupado: Esc no cierra');
  assert.equal(m.toasts.at(-1), 'Esperá a que termine el cambio.');
  soltar();
  await corriendo;
  const despues = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
  m.panel.alCancelar(despues);
  assert.equal(despues.defaultPrevented, false, 'al terminar, Esc vuelve a cerrar');
});

await testA('panel: reabrir con la ficha caída NO deja vigente el «Solo …» anterior (arranca en todos los talles)', async () => {
  // la caja de talles queda oculta porque la ficha no cargó, pero el cambio igual tiene que ir a los 3 talles del seguimiento
  const m = montarPanel({ fichaCaida: true });
  await abrirCon(m, regA, segA());
  assert.equal(m.$('pub-talles-caja').hidden, true, 'la caja queda oculta');
  assert.equal(m.$('pub-alcance').value, 'todos');
  await m.panel.accion('precio', { precio: 500 });
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3'], 'va a los 3 del seguimiento');
  assert.match(m.toasts.at(-1), /en los 3 talles/);

  // la elección de un uso anterior (el select ya tenía opciones y «Solo 42» elegido) no sobrevive a reabrir, ni antes de que cargue la ficha
  const n = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(n, regA, segA());
  n.$('pub-alcance').value = 'MLA3';
  assert.equal(n.$('pub-alcance').value, 'MLA3');
  const reabriendo = n.panel.abrir(regA);   // reabre sin esperar la ficha
  assert.equal(n.$('pub-alcance').value, 'todos', 'recién abierto, antes de que cargue la ficha, ya está en todos');
  await reabriendo;
  await tick();
  assert.equal(n.$('pub-alcance').value, 'todos');
  n.llamadas.length = 0;
  await n.panel.accion('pausar');
  assert.deepEqual(n.ids(), ['MLA1', 'MLA2', 'MLA3']);
});

await testA('panel: al repintar se conserva el talle elegido, y si ese talle ya no está se vuelve a «todos»', async () => {
  const m = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(m, regA, segA());
  assert.deepEqual(m.$('pub-alcance').opciones.map(o => o.value), ['todos', 'MLA1', 'MLA2', 'MLA3']);
  assert.deepEqual(m.$('pub-alcance').opciones.map(o => o.text), ['Todos los talles (3)', 'Solo 40', 'Solo 41', 'Solo 42']);
  m.$('pub-alcance').value = 'MLA2';
  m.panel.pintarTalles();
  assert.equal(m.$('pub-alcance').value, 'MLA2', 'repintar no pierde lo elegido');
  m.panel.pintarTalles();
  assert.equal(m.$('pub-alcance').value, 'MLA2');
  m.pub.items = m.pub.items.filter(i => i.id !== 'MLA2');   // ese talle ya no está
  m.panel.pintarTalles();
  assert.equal(m.$('pub-alcance').value, 'todos');
  assert.equal(m.$('pub-talles-caja').hidden, false, 'quedan 2: la caja se ve');
  m.pub.items = m.pub.items.slice(0, 1);
  m.panel.pintarTalles();
  assert.equal(m.$('pub-talles-caja').hidden, true, 'con uno solo la caja se oculta');
});

await testA('panel: cambiar de publicación mientras corre un cambio en varios talles NO mezcla los estados (el precio de B no va a los talles de A)', async () => {
  const nuevoSegA = { A: { ...segA(['activa', 'activa', 'activa']), precio: 100 } };
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, seguimientoNuevo: () => nuevoSegA });
  await abrirCon(m, regA, segA());
  const segB = { mlId: 'MLB1', estado: 'activa', precio: 777, disponibles: 2 };
  m.historialVista.seguimiento.B = segB;
  const soltar = m.retener('MLA2');
  const deA = m.panel.accion('precio', { precio: 100 });
  await tick();
  // el diálogo se reabre en B por la fuerza (aunque Esc esté frenado, la segunda barrera tiene que aguantar)
  await m.panel.abrir(regB);
  await tick();
  assert.equal(m.pub.reg, regB);
  soltar();
  await deA;
  // el cambio de A se hizo completo y con SU precio
  assert.deepEqual(m.puts().map(l => [l.ruta.split('/').pop(), l.cuerpo.precio]), [['MLA1', 100], ['MLA2', 100], ['MLA3', 100]]);
  // pero el panel sigue siendo el de B
  assert.equal(m.pub.reg, regB);
  assert.strictEqual(m.pub.seg, segB, 'pub.seg sigue siendo el de B');
  assert.deepEqual(m.pub.items.map(i => i.id), ['MLB1'], 'los ítems son los de B');
  assert.deepEqual(m.panel.idsDelPanel(), ['MLB1'], 'lo que se cambie ahora va solo a B');
  assert.deepEqual(m.panel.itemsDelPanel(), []);
  assert.deepEqual(m.$('pub-alcance').opciones.map(o => o.value), ['todos', 'MLB1'], 'el selector es el de B (ninguno de los talles de A)');
  assert.equal(m.$('pub-talles-caja').hidden, true, 'y con un solo ítem la caja sigue oculta');
  assert.equal(m.$('pub-precio').value, '777', 'el precio escrito de B no se tocó');
  assert.strictEqual(m.historialVista.seguimiento.A, nuevoSegA.A, 'el historial de A sí se actualizó');
  assert.equal(m.pub.ocupado, false);
  assert.ok(m.botones.every(b => b.disabled === false));
  // el siguiente cambio de B va solo a B
  m.llamadas.length = 0;
  await m.panel.accion('precio', { precio: 123 });
  assert.deepEqual(m.ids(), ['MLB1']);
  assert.equal(m.puts()[0].cuerpo.precio, 123);
});

await testA('panel: cambiar el stock de varios talles con otra publicación abierta no pisa el stock que se ve de B', async () => {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, seguimientoNuevo: () => ({ A: segA() }) });
  await abrirCon(m, regA, segA());
  m.historialVista.seguimiento.B = { mlId: 'MLB1', estado: 'activa', precio: 777, disponibles: 2 };
  const soltar = m.retener('MLA2');
  const deA = m.panel.accion('stock', { stock: 40 });
  await tick();
  await m.panel.abrir(regB);
  await tick();
  assert.equal(m.$('pub-stock').value, '2');
  soltar();
  await deA;
  assert.equal(m.$('pub-stock').value, '2', 'el stock que se ve sigue siendo el de B');
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3']);
  assert.equal(m.pub.reg, regB);
});

await testA('panel: lo mismo con una sola publicación: el resultado de A no pisa el seguimiento ni el stock que se ve de B', async () => {
  const m = montarPanel({ fichas: { A: { ...fichaA(), ml: { items: [{ id: 'MLA1' }] } }, B: fichaB() } });
  const segUnaA = { mlId: 'MLA1', estado: 'activa', precio: 1000, disponibles: 5, visitas: 11, vendidas: 3 };
  const segB = { mlId: 'MLB1', estado: 'pausada', precio: 777, disponibles: 2, visitas: 99 };
  await abrirCon(m, regA, segUnaA);
  m.historialVista.seguimiento.B = segB;
  const soltar = m.retener('MLA1');
  const deA = m.panel.accion('stock', { stock: 40 });
  await tick();
  await m.panel.abrir(regB);
  await tick();
  assert.equal(m.$('pub-stock').value, '2');
  soltar();
  await deA;
  assert.strictEqual(m.pub.seg, segB, 'pub.seg sigue siendo el de B');
  assert.equal(m.$('pub-stock').value, '2', 'el stock que se ve es el de B, no los 40 de A');
  assert.equal(m.historialVista.seguimiento.A.disponibles, 40, 'el de A sí quedó actualizado');
  assert.deepEqual([m.historialVista.seguimiento.A.visitas, m.historialVista.seguimiento.A.vendidas], [11, 3], 'con lo suyo (visitas y ventas de A), no con lo de B');
  assert.equal(m.historialVista.seguimiento.A.mlId, 'MLA1');
  assert.equal(m.historialVista.seguimiento.B, segB);
  assert.equal(m.$('pub-reactivar').hidden, false, 'el panel pintado es el de B (pausada)');
});

await testA('panel: cambiar la descripción con otra publicación abierta guarda el borrador de la publicación CORRECTA, nunca el de la otra', async () => {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() } });
  await abrirCon(m, regA, segA());
  m.historialVista.seguimiento.B = { mlId: 'MLB1', estado: 'activa', precio: 777 };
  const soltar = m.retener('MLA3');
  const deA = m.panel.accion('descripcion', { descripcion: '  nueva de A  ' });
  await tick();
  await m.panel.abrir(regB);
  await tick();
  assert.equal(m.$('pub-descripcion').value, 'desc B');
  soltar();
  await deA;
  const guardados = m.llamadas.filter(l => l.metodo === 'PUT' && /^\/api\/registros\//.test(l.ruta));
  assert.equal(guardados.length, 1, 'un solo borrador guardado');
  assert.equal(guardados[0].ruta, '/api/registros/A', 'en el registro de A');
  assert.deepEqual(guardados[0].cuerpo, { publicacion: { titulo: 'Zapas A', descripcion: 'nueva de A' } }, 'con el borrador de A y la descripción de A, no el de B');
  assert.equal(m.$('pub-descripcion').value, 'desc B', 'el texto que se ve de B no se pisó con el de A');
  assert.ok(!m.llamadas.some(l => l.ruta === '/api/registros/B' && l.metodo === 'PUT'), 'nada se guardó sobre B');
  // sin cambiar de publicación, el texto limpio sí se muestra y el borrador queda con la descripción nueva
  const n = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(n, regA, segA());
  await n.panel.accion('descripcion', { descripcion: '  nueva  ' });
  assert.equal(n.$('pub-descripcion').value, 'nueva');
  assert.equal(n.pub.ficha.publicacion.descripcion, 'nueva');
  assert.match(n.toasts.at(-1), /^Descripción cambiada en los 3 talles/);
});

await testA('panel: la ficha de una publicación que llega tarde (ya abrieron otra) se descarta y no pisa el panel', async () => {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() } });
  const soltarA = m.retener('ficha:A');
  m.historialVista.seguimiento.A = segA();
  m.historialVista.seguimiento.B = { mlId: 'MLB1', estado: 'activa', precio: 777 };
  await m.panel.abrir(regA);          // la ficha de A queda esperando
  await m.panel.abrir(regB);
  await tick();
  assert.equal(m.$('pub-descripcion').value, 'desc B');
  assert.deepEqual(m.pub.items.map(i => i.id), ['MLB1']);
  soltarA();                          // llega la de A cuando el panel ya es de B
  await tick();
  assert.equal(m.$('pub-descripcion').value, 'desc B', 'la descripción de A no pisa la de B');
  assert.deepEqual(m.pub.items.map(i => i.id), ['MLB1'], 'ni sus talles');
  assert.equal(m.pub.ficha.id, 'B');
  assert.deepEqual(m.$('pub-alcance').opciones.map(o => o.value), ['todos', 'MLB1']);
});

await testA('panel: sin seguimiento todavía, un registro con varios talles igual cambia en todos y pide el seguimiento después', async () => {
  const m = montarPanel({ fichas: { A: fichaA() }, seguimientoNuevo: () => ({ A: segA() }) });
  await abrirCon(m, regA, null);          // el historial todavía no trajo el seguimiento
  assert.equal(m.pub.seg, null);
  await m.panel.accion('stock', { stock: 3 });
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3'], 'los ítems salen de la ficha y el id de siempre del registro');
  assert.ok(m.llamadas.some(l => l.ruta === 'cargarSeguimiento'), 'con varios se vuelve a pedir el seguimiento');
  assert.equal(m.pub.seg.talles.length, 3, 'y el panel toma el nuevo');
  assert.equal(m.$('pub-stock').value, '3');
});

test('panel: «Reactivar» sigue a mano si algún talle quedó pausado, aunque el estado agregado diga «activa»', async () => {
  const m = montarPanel();
  const con = (est, talles) => { m.pub.reg = regA; m.pub.seg = { mlId: 'MLA1', estado: est, talles }; m.panel.pintar(); return { reactivar: m.$('pub-reactivar').hidden, pausar: m.$('pub-pausar').hidden, vendida: m.$('pub-vendida').hidden }; };
  const t = estados => estados.map((estado, i) => ({ id: `MLA${i + 1}`, estado }));
  assert.deepEqual(con('activa', t(['activa', 'pausada', 'activa'])), { reactivar: false, pausar: false, vendida: false }, 'mezcla: se puede pausar y reactivar los que faltan');
  assert.deepEqual(con('activa', t(['activa', 'activa'])), { reactivar: true, pausar: false, vendida: false }, 'todas activas: no hay nada que reactivar');
  assert.deepEqual(con('pausada', t(['pausada', 'pausada'])), { reactivar: false, pausar: true, vendida: false }, 'todas pausadas');
  assert.deepEqual(con('pausada', undefined), { reactivar: false, pausar: true, vendida: false }, 'una sola pausada');
  assert.deepEqual(con('activa', undefined), { reactivar: true, pausar: false, vendida: false }, 'una sola activa');
  assert.deepEqual(con('vendida', t(['vendida', 'pausada'])), { reactivar: false, pausar: true, vendida: true }, 'cerrada: queda el aviso de cerrada y no se ofrece vender de nuevo');
  assert.equal(m.$('pub-cerrada').hidden, false);
  for (const id of ['pub-precio', 'pub-stock', 'pub-descripcion']) assert.equal(m.$(id).disabled, true, `${id} bloqueado si está cerrada`);
  con('activa', t(['activa', 'activa']));
  for (const id of ['pub-precio', 'pub-stock', 'pub-descripcion']) assert.equal(m.$(id).disabled, false);
  assert.equal(m.$('pub-resumen').textContent, 'Activa · 2 talles');
});

await testA('panel: reactivar con fallo parcial se puede reintentar desde el panel y termina de reactivar los que faltaban', async () => {
  const m = montarPanel({ fichas: { A: fichaA() }, fallan: ['MLA2'],
    seguimientoNuevo: () => ({ A: segA(['activa', 'pausada', 'activa']) }) });
  await abrirCon(m, regA, segA(['pausada', 'pausada', 'pausada']));
  assert.equal(m.$('pub-reactivar').hidden, false);
  await m.panel.accion('reactivar');
  assert.match(m.toasts.at(-1), /^Publicación activa de nuevo en 2 de 3 talles\. No se pudo en: 41/);
  // el agregado ahora es «activa» pero uno sigue pausado: el botón tiene que seguir ahí
  assert.equal(m.pub.seg.estado, 'activa');
  assert.equal(m.$('pub-reactivar').hidden, false, 'Reactivar sigue visible para reintentar');
});

await testA('panel: «Marcar vendida» pide confirmar diciendo cuántos talles cierra, y la confirmación se anula si cambia «Aplicar a»', async () => {
  const m = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(m, regA, segA());
  const b = () => m.$('pub-vendida').textContent;
  await m.panel.tocarVendida();
  assert.equal(b(), '¿Seguro? Tocá otra vez para cerrar los 3 talles');
  assert.equal(m.puts().length, 0, 'el primer toque no manda nada');
  // se cambia el selector: la confirmación ya no vale (ahora cerraría otra cosa)
  m.$('pub-alcance').value = 'MLA2';
  m.panel.alCambiarAlcance();
  assert.equal(b(), 'Marcar vendida');
  m.reloj.t += 1000;
  await m.panel.tocarVendida();   // este toque NO confirma: vuelve a pedir, ahora para 1 solo
  assert.equal(m.puts().length, 0, 'sin confirmación nueva no cierra nada');
  assert.equal(b(), '¿Seguro? Tocá otra vez para cerrarla');
  m.reloj.t += 1000;
  await m.panel.tocarVendida();   // segundo toque, dentro del plazo: cierra solo el elegido
  assert.deepEqual(m.ids(), ['MLA2']);
  assert.equal(m.puts()[0].cuerpo.accion, 'vendida');
  assert.equal(b(), 'Marcar vendida');
});

await testA('panel: la confirmación de «vendida» con exactamente 2 talles dice «los 2 talles», vence a los 6 segundos y cierra a los dos', async () => {
  const dos = { ...fichaA(), ml: { items: talles3.slice(0, 2) } };
  const m = montarPanel({ fichas: { A: dos } });
  await abrirCon(m, regA, { ...segA(), talles: segA().talles.slice(0, 2) });
  await m.panel.tocarVendida();
  assert.equal(m.$('pub-vendida').textContent, '¿Seguro? Tocá otra vez para cerrar los 2 talles');
  // pasan más de 6 segundos: el segundo toque ya no confirma, vuelve a pedir
  m.reloj.t += 6001;
  await m.panel.tocarVendida();
  assert.equal(m.puts().length, 0);
  assert.equal(m.$('pub-vendida').textContent, '¿Seguro? Tocá otra vez para cerrar los 2 talles');
  m.reloj.t += 5999;
  await m.panel.tocarVendida();
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2']);
  assert.match(m.toasts.at(-1), /^Marcada como vendida en los 2 talles\.$/);
  // una sola publicación: «cerrarla»
  const u = montarPanel({ fichas: { B: fichaB() } });
  await abrirCon(u, regB, { mlId: 'MLB1', estado: 'activa', precio: 777 });
  await u.panel.tocarVendida();
  assert.equal(u.$('pub-vendida').textContent, '¿Seguro? Tocá otra vez para cerrarla');
  await u.panel.tocarVendida();
  assert.deepEqual(u.ids(), ['MLB1']);
  assert.equal(u.toasts.at(-1), 'Marcada como vendida: la publicación quedó cerrada.');
});

await testA('panel: si el talle elegido desaparece al repintar (cambió la ficha), la confirmación de «vendida» también se anula', async () => {
  const m = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(m, regA, segA());
  m.$('pub-alcance').value = 'MLA3';
  await m.panel.tocarVendida();
  assert.equal(m.$('pub-vendida').textContent, '¿Seguro? Tocá otra vez para cerrarla');
  m.pub.items = m.pub.items.filter(i => i.id !== 'MLA3');
  m.panel.pintarTalles();   // MLA3 ya no está: el alcance pasa a «todos»
  assert.equal(m.$('pub-alcance').value, 'todos');
  assert.equal(m.$('pub-vendida').textContent, 'Marcar vendida');
  // abrir otra publicación también la anula
  await m.panel.tocarVendida();
  assert.match(m.$('pub-vendida').textContent, /^¿Seguro/);
  m.historialVista.seguimiento.B = { mlId: 'MLB1', estado: 'activa', precio: 777 };
  await m.panel.abrir(regB);
  assert.equal(m.$('pub-vendida').textContent, 'Marcar vendida');
});

await testA('panel: una sola publicación (sin talles) conserva el comportamiento de siempre: un PUT, seguimiento y stock actualizados', async () => {
  const m = montarPanel({ fichas: { B: fichaB() } });
  const seg = { mlId: 'MLB1', estado: 'activa', precio: 777, disponibles: 2 };
  await abrirCon(m, regB, seg);
  assert.equal(m.$('pub-stock').value, '2');
  assert.equal(m.$('pub-talles-caja').hidden, true);
  await m.panel.accion('stock', { stock: 12 });
  assert.deepEqual(m.ids(), ['MLB1']);
  assert.equal(m.toasts.at(-1), 'Stock cambiado.');
  assert.equal(m.pub.seg.disponibles, 12);
  assert.equal(m.historialVista.seguimiento.B.disponibles, 12);
  assert.equal(m.$('pub-stock').value, '12');
  assert.ok(m.llamadas.some(l => l.ruta === 'dibujarHistorial'), 'se repinta el historial');
  assert.ok(!m.llamadas.some(l => l.ruta === 'cargarSeguimiento'), 'una sola: no se vuelve a pedir el seguimiento');
  await m.panel.accion('precio', { precio: 800 });
  assert.equal(m.pub.seg.precio, 800);
  await m.panel.accion('pausar');
  assert.equal(m.pub.seg.estado, 'pausada');
  assert.equal(m.$('pub-reactivar').hidden, false);
  // con varios talles sí se vuelve a pedir el seguimiento (y se repintan los talles)
  const v = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(v, regA, segA());
  v.llamadas.length = 0;
  await v.panel.accion('precio', { precio: 5 });
  assert.ok(v.llamadas.some(l => l.ruta === 'cargarSeguimiento'), 'varios: se vuelve a pedir');
  assert.ok(v.llamadas.some(l => l.ruta === 'dibujarTalles'), 'y se repintan los talles');
  assert.equal(v.$('pub-stock').value, '5', 'el stock que se ve es el que devolvió ML');
  // sin id de MercadoLibre no se manda nada
  const s = montarPanel();
  await abrirCon(s, { id: 'X', titulo: 'x', precio: 1 }, null);
  await s.panel.accion('precio', { precio: 1 });
  assert.equal(s.puts().length, 0);
  assert.match(s.toasts.at(-1), /no tiene id de MercadoLibre/);
  assert.equal(s.pub.ocupado, false);
});

await testA('panel: precio y stock a VARIOS talles piden confirmar con un segundo toque (el valor y los talles tienen que ser los mismos)', async () => {
  for (const [accion, datos, texto] of [['precio', { precio: 4500 }, 'el precio'], ['stock', { stock: 7 }, 'el stock']]) {
    const m = montarPanel({ fichas: { A: fichaA() } });
    await abrirCon(m, regA, segA());
    await m.panel.pedirCambio(accion, datos);
    assert.equal(m.puts().length, 0, `${accion}: el primer toque no manda nada`);
    assert.equal(m.toasts.at(-1), `Esto deja ${texto} de los 3 talles en el mismo valor, y pisa el que tenga cada uno. Tocá otra vez para confirmar.`);
    m.reloj.t += 2000;
    await m.panel.pedirCambio(accion, datos);
    assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3'], `${accion}: el segundo toque cambia los 3`);
    assert.match(m.toasts.at(-1), /en los 3 talles\.$/);
    // ya se usó: otro toque vuelve a pedir
    m.llamadas.length = 0;
    m.reloj.t += 100;
    await m.panel.pedirCambio(accion, datos);
    assert.equal(m.puts().length, 0, `${accion}: la confirmación se gasta`);
  }
});

await testA('panel: la confirmación de precio/stock se pierde si cambia el valor, el talle elegido, el tiempo (6 s) o la publicación abierta', async () => {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() } });
  await abrirCon(m, regA, segA());
  const aviso = () => m.toasts.at(-1).startsWith('Esto deja');
  // otro valor
  await m.panel.pedirCambio('precio', { precio: 100 });
  await m.panel.pedirCambio('precio', { precio: 200 });
  assert.equal(m.puts().length, 0, 'otro precio: vuelve a pedir');
  assert.ok(aviso());
  // otro talle elegido
  m.$('pub-alcance').value = 'todos';
  await m.panel.pedirCambio('stock', { stock: 3 });
  m.$('pub-alcance').value = 'MLA1';
  await m.panel.pedirCambio('stock', { stock: 3 });   // ahora es 1 talle: no hace falta confirmar, va directo
  assert.deepEqual(m.ids(), ['MLA1'], 'con un solo talle elegido no se pide confirmar');
  m.llamadas.length = 0;
  // otra acción distinta con el mismo valor
  m.$('pub-alcance').value = 'todos';
  await m.panel.pedirCambio('precio', { precio: 50 });
  await m.panel.pedirCambio('stock', { stock: 50 });
  assert.equal(m.puts().length, 0, 'precio y stock no se confirman uno con el otro');
  // pasó el plazo
  m.reloj.t += 6000;
  await m.panel.pedirCambio('stock', { stock: 50 });
  assert.equal(m.puts().length, 0, 'a los 6 s ya no vale');
  m.reloj.t += 5999;
  await m.panel.pedirCambio('stock', { stock: 50 });
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3'], 'dentro del plazo, sí');
  // cambian los talles entre un toque y el otro (la ficha se recarga con menos): también hay que confirmar de nuevo
  m.llamadas.length = 0;
  m.reloj.t += 10000;
  await m.panel.pedirCambio('precio', { precio: 77 });
  m.pub.items = m.pub.items.filter(i => i.id !== 'MLA3');
  m.panel.pintarTalles();
  await m.panel.pedirCambio('precio', { precio: 77 });
  assert.equal(m.puts().length, 0, 'con otros talles no vale la confirmación anterior');
  await m.panel.pedirCambio('precio', { precio: 77 });
  assert.deepEqual(m.ids(), ['MLA1', 'MLA2'], 'confirmado de nuevo, va a los 2 que quedan');
  // otra acción en el medio (pausar) también anula la confirmación pendiente
  m.llamadas.length = 0;
  await m.panel.pedirCambio('stock', { stock: 8 });
  await m.panel.pedirCambio('pausar');
  m.llamadas.length = 0;
  await m.panel.pedirCambio('stock', { stock: 8 });
  assert.equal(m.puts().length, 0, 'después de otra acción hay que volver a confirmar');
  // se reabre la publicación entre un toque y el otro (panel nuevo: mismos talles y mismo valor, solo cambia que se reabrió)
  const n = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(n, regA, segA());
  await n.panel.pedirCambio('precio', { precio: 10 });
  await n.panel.abrir(regA);
  await tick();
  await n.panel.pedirCambio('precio', { precio: 10 });
  assert.equal(n.puts().length, 0, 'reabrir la publicación anula la confirmación pendiente');
  await n.panel.pedirCambio('precio', { precio: 10 });
  assert.deepEqual(n.ids(), ['MLA1', 'MLA2', 'MLA3'], 'y confirmando otra vez, va');
});

await testA('panel: lo que no pisa valores de cada talle (descripción, pausar, reactivar, vendida) y una sola publicación NO piden este segundo toque', async () => {
  const m = montarPanel({ fichas: { A: fichaA() } });
  await abrirCon(m, regA, segA());
  for (const [accion, datos] of [['descripcion', { descripcion: 'x' }], ['pausar', {}], ['reactivar', {}]]) {
    m.llamadas.length = 0;
    await m.panel.pedirCambio(accion, datos);
    assert.deepEqual(m.ids(), ['MLA1', 'MLA2', 'MLA3'], `${accion}: va directo`);
  }
  const u = montarPanel({ fichas: { B: fichaB() } });
  await abrirCon(u, regB, { mlId: 'MLB1', estado: 'activa', precio: 777, disponibles: 2 });
  await u.panel.pedirCambio('precio', { precio: 900 });
  assert.deepEqual(u.ids(), ['MLB1'], 'una sola publicación: directo, sin confirmar');
  assert.equal(u.toasts.at(-1), 'Precio cambiado.');
});

test('gtinValidoApp acepta solo 8, 12, 13 y 14 dígitos aunque el control sea válido en otros largos', () => {
  const control = c => { const s = [...c].reverse().reduce((a, n, i) => a + Number(n) * (i % 2 === 0 ? 3 : 1), 0); return (10 - (s % 10)) % 10; };
  const cuerpoDe = largo => '7790895000997123'.slice(0, largo - 1);
  for (const largo of [8, 12, 13, 14]) { const c = cuerpoDe(largo) + control(cuerpoDe(largo)); assert.equal(front.gtinValidoApp(c), true, `largo ${largo}`); assert.equal(gtinValido(c), true); }
  for (const largo of [1, 5, 7, 9, 10, 11, 15, 16]) {
    const c = cuerpoDe(largo) + control(cuerpoDe(largo));
    assert.equal(front.gtinValidoApp(c), false, `largo ${largo} con control válido`);
    assert.equal(gtinValido(c), false, `worker, largo ${largo}`);
  }
});

test('el panel está cableado en app.js, index.html y sw.js (panel.js se carga antes que app.js y entra al shell offline)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<select id="pub-alcance">/);
  assert.ok(html.indexOf('src="panel.js') > 0 && html.indexOf('src="panel.js') < html.indexOf('src="app.js'), 'panel.js antes de app.js');
  assert.match(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), /'panel\.js\?v=\d+'/, 'panel.js en el shell del service worker');
  assert.match(fuenteApp, /const panel = crearPanelPublicacion\(\{[\s\S]*?idsDeAlcance, aplicarEnCadaItem, textoResultado/, 'app.js arma el panel con los helpers compartidos');
  assert.match(fuenteApp, /\$\('pub-vendida'\)\.addEventListener\('click', panel\.tocarVendida\)/);
  assert.match(fuenteApp, /\$\('pub-alcance'\)\.addEventListener\('change', panel\.alCambiarAlcance\)/);
  assert.match(fuenteApp, /\$\('pub'\)\.addEventListener\('cancel', panel\.alCancelar\)/);
  assert.match(fuenteApp, /panel\.pedirCambio\('precio', \{ precio: v \}\);/, 'el botón de precio pide confirmar con varios talles');
  assert.match(fuenteApp, /panel\.pedirCambio\('stock', \{ stock: v \}\);/, 'y el de stock también');
  assert.doesNotMatch(fuenteApp, /accionPublicacion\('(precio|stock)'/, 'ya no se llama directo');
  assert.match(fuenteApp, /const abrirPublicacion = panel\.abrir;/);
  assert.match(fuenteApp, /const accionPublicacion = panel\.accion;/);
  assert.doesNotMatch(html, /valen para el primer talle/);
  assert.doesNotMatch(readFileSync(new URL('../README.md', import.meta.url), 'utf8'), /valen para el primer talle/);
  // el panel real no usa el DOM ni fetch por su cuenta: todo entra por dependencias
  const panelFuente = readFileSync(new URL('../panel.js', import.meta.url), 'utf8');
  assert.doesNotMatch(panelFuente, /\bdocument\b|\bfetch\(|\bwindow\./, 'panel.js solo toca lo que recibe');
});

/*FIN_PANEL_TESTS*/

/* ---------- cierre automático: el aviso fijo al principio y al final de la descripción ---------- */

test('conAvisoFijo: el aviso va al principio y al final, sin repetirse, y aplicarlo dos veces da lo mismo', () => {
  const f = front.conAvisoFijo;
  const A = 'RETIRO POR ZONA X\nNO SE REALIZAN ENVÍOS';
  const D = 'Colchón de 1 plaza.\n\n- Marca: Flou\n- Estado: usado';
  assert.equal(f(D, A), `${A}\n\n${D}\n\n${A}`, 'principio y final, separados por una línea en blanco');
  // aplicarlo de nuevo no cambia nada
  const una = f(D, A);
  assert.equal(f(una, A), una);
  assert.equal(f(f(una, A), A), una);
  // ya está solo en un extremo: se agrega en el otro
  assert.equal(f(`${A}\n\n${D}`, A), `${A}\n\n${D}\n\n${A}`, 'estaba al principio: falta el final');
  assert.equal(f(`${D}\n\n${A}`, A), `${A}\n\n${D}\n\n${A}`, 'estaba al final: falta el principio');
  // en el medio no cuenta: se agrega en los dos extremos
  const medio = `Hola\n\n${A}\n\nChau`;
  assert.equal(f(medio, A), `${A}\n\n${medio}\n\n${A}`);
  // se reconoce igual con otras mayúsculas, saltos de línea de Windows y espacios de más
  const parecido = '  retiro por zona x \r\n  no se realizan   envíos  ';
  const yaPuesto = `${parecido}\n\nCuerpo\n\n${parecido}`;
  assert.equal(f(yaPuesto, A), yaPuesto.trim(), 'ya está en los dos extremos: no se agrega nada (solo se recortan los bordes)');
  assert.equal(f(`${parecido}\n\nCuerpo`, A).split(/zona x/i).length - 1, 2, 'solo falta el final: queda dos veces en total');
  // la descripción es el aviso mismo: no se duplica
  assert.equal(f(A, A), A);
  // se recorta el aviso y la descripción
  assert.equal(f('  hola  ', '  AVISO  '), 'AVISO\n\nhola\n\nAVISO');
  // sin aviso o sin descripción: tal cual vino
  for (const sinAviso of [undefined, null, '', '   ', '\n']) assert.equal(f(D, sinAviso), D, JSON.stringify(sinAviso));
  for (const sinDesc of [undefined, null, '', '   ']) assert.equal(f(sinDesc, A), String(sinDesc ?? ''), JSON.stringify(sinDesc));
  assert.equal(f(42, 'A'), 'A\n\n42\n\nA', 'un valor raro se trata como texto');
  assert.equal(f('  hola  \n', ''), '  hola  \n', 'sin aviso devuelve el texto EXACTO, sin recortarlo');
  assert.equal(f('   ', 'AVISO'), '   ', 'sin descripción devuelve lo mismo, sin agregar nada');
});

test('el cierre automático está cableado: casilla en Ajustes y aplicado al armar, al publicar y al cambiar la descripción', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<input id="cierre-auto" type="checkbox">/);
  assert.match(fuenteApp, /const cierreAuto = \(\) => local\('vendeloya\.cierre-auto'\) === '1' && !!cierre\(\);/, 'solo vale con un cierre guardado');
  assert.match(fuenteApp, /const conCierreAuto = texto => \(cierreAuto\(\) \? conAvisoFijo\(texto, cierre\(\)\) : texto\);/);
  assert.match(fuenteApp, /descripcion: conCierreAuto\(\$\('descripcion'\)\.value\),/, 'lo que se revisa y se publica lleva el cierre');
  assert.match(fuenteApp, /\$\('descripcion'\)\.value = conCierreAuto\(p\.descripcion \|\| ''\);/, 'y se ve en el campo al armar');
  assert.match(fuenteApp, /descripcion: conCierreAuto\(\$\('pub-descripcion'\)\.value\) \}\);/, 'y al cambiar la descripción de una ya publicada');
  assert.match(fuenteApp, /\$\('cierre-auto'\)\.checked = cierreAuto\(\);/, 'Ajustes muestra la casilla como quedó');
  assert.match(fuenteApp, /\$\('agregar-cierre'\)\.hidden = !cierre\(\) \|\| cierreAuto\(\);/, 'con el automático el botón manual sobra');
  assert.match(fuenteApp, /if \(!texto\) \{ local\('vendeloya\.cierre-auto', null\);/, 'borrar el cierre apaga el automático');
});

/* ---------- variantes con color y fotos propias ---------- */

test('limpiarVariantes con color y fotos: talle + color como clave, índices de fotos, solo color, y errores claros', () => {
  assert.deepEqual(limpiarVariantes([{ talle: '40', color: 'Rojo', fotos: [2, 0, 2] }, { talle: '40', color: 'Azul' }, { talle: '40', color: ' rojo ' }, { color: 'Verde', cantidad: '2' }, { talle: ' ', color: ' ' }]),
    [{ talle: '40', color: 'Rojo', fotos: [0, 2] }, { talle: '40', color: 'Azul' }, { color: 'Verde', cantidad: 2 }],
    'el mismo talle con otro color es otra variante; el mismo talle y color (sin importar mayúsculas) no se repite');
  assert.deepEqual(limpiarVariantes([{ talle: '41', fotos: [] }, { talle: '42', fotos: null }]), [{ talle: '41' }, { talle: '42' }], 'fotos vacías = todas');
  for (const malo of [[-1], [1.5], ['a'], [100], [0, 'x']]) assert.throws(() => limpiarVariantes([{ talle: '40', fotos: malo }]), /fotos del talle 40/, JSON.stringify(malo));
  assert.throws(() => limpiarVariantes([{ color: 'Rojo', cantidad: 0 }]), /cantidad del color Rojo/);
  assert.throws(() => limpiarVariantes([{ talle: '40', color: 'Rojo', precio: -1 }]), /precio del talle 40 · Rojo/);
  const grilla = ['38', '39', '40', '41'].flatMap(t => ['Rojo', 'Azul', 'Verde'].map(color => ({ talle: t, color })));
  assert.equal(limpiarVariantes(grilla).length, 12);
  assert.throws(() => limpiarVariantes([...grilla, { talle: '42', color: 'Rojo' }]), /máximo es 12/);
});

test('etiquetaVariante / fotosDeVariante / conVariante con color: nombres, subconjunto de fotos y atributos', () => {
  assert.equal(etiquetaVariante({ talle: '40' }), 'talle 40');
  assert.equal(etiquetaVariante({ color: 'Rojo' }), 'color Rojo');
  assert.equal(etiquetaVariante({ talle: '40', color: 'Rojo' }), 'talle 40 · Rojo');
  const fotos = ['a', 'b', 'c'];
  assert.equal(fotosDeVariante(fotos, { talle: '40' }), fotos, 'sin fotos propias: todas');
  assert.deepEqual(fotosDeVariante(fotos, { talle: '40', fotos: [0, 2] }), ['a', 'c']);
  assert.throws(() => fotosDeVariante(fotos, { talle: '40', fotos: [3] }), /La foto 4 de talle 40 no existe: la publicación tiene 3/);
  const base = { titulo: 'Zapas', talles: [{ talle: '40' }], atributos: [{ id: 'SIZE', valor: '', opciones: [] }, { id: 'COLOR', valor: 'Negro', opciones: [{ id: '1', nombre: 'Negro' }], nombre: 'Color' }, { id: 'BRAND', valor: 'X' }] };
  const a = conVariante(base, { talle: '40', color: 'Rojo' });
  assert.equal(a.atributos.find(x => x.id === 'SIZE').valor, '40');
  assert.equal(a.atributos.filter(x => x.id === 'COLOR').length, 1);
  assert.equal(a.atributos.find(x => x.id === 'COLOR').valor, 'Rojo');
  assert.equal(a.atributos.find(x => x.id === 'COLOR').nombre, 'Color', 'conserva la definición del atributo');
  assert.equal(a.atributos.find(x => x.id === 'BRAND').valor, 'X');
  const b = conVariante(base, { color: 'Azul' });
  assert.equal(b.atributos.find(x => x.id === 'SIZE').valor, '', 'solo color: no toca SIZE');
  assert.equal(b.atributos.find(x => x.id === 'COLOR').valor, 'Azul');
  const c = conVariante({ titulo: 'X', atributos: [] }, { color: 'Rojo' });
  assert.deepEqual(c.atributos.map(x => [x.id, x.valor]), [['COLOR', 'Rojo']]);
  assert.equal(base.atributos[1].valor, 'Negro', 'no muta la original');
  assert.deepEqual(base.talles, [{ talle: '40' }]);
});

await testA('Worker: cada variante lleva su color, su talle con fila de guía y solo sus fotos; solo-color anda sin guía; foto inexistente frena todo', async () => {
  const { default: worker } = await import('./worker.js');
  const zap = contrato.casos.find(x => x.categoria.id === 'MLA109027');
  const tal = contrato.casos.find(x => x.categoria.id === 'MLA5232');
  const llamadas = [];
  const validados = [];
  const creados = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return r(200, { id: 77, nickname: 'prueba', tags: ['user_product_seller'] });
    if (ruta === '/categories/MLA109027/attributes') return r(200, zap.atributos);
    if (ruta === '/categories/MLA109027') return r(200, zap.categoria);
    if (ruta === '/categories/MLA5232/attributes') return r(200, tal.atributos);
    if (ruta.startsWith('/sites/MLA/domain_discovery/search')) return r(200, zap.discovery);
    if (ruta === '/catalog/charts/search') return r(200, { charts: [{ id: '426238', type: 'STANDARD', names: { MLA: 'Standard' } }] });
    if (ruta === '/catalog/charts/426238') return r(200, guiaFalsa());
    if (ruta === '/items/validate') { validados.push(JSON.parse(init.body)); return r(200, {}); }
    if (ruta === '/items') { creados.push(JSON.parse(init.body)); return r(201, { id: `MLA77700${creados.length}`, permalink: 'p', status: 'active' }); }
    if (ruta.endsWith('/description')) return r(201, {});
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 77, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo) => {
      const res = await worker.fetch(new Request(`https://w.test${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: res.status, ...(await res.json()) };
    };
    const fotos = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }];
    const zapCuerpo = variantes => ({ fotos, publicacion: { titulo: 'Zapatillas running', categoria: 'MLA109027', precio: 30000, condicion: 'usado', cantidad: 1, tipoPublicacion: 'gold_special',
      envio: 'retiro', descripcion: 'Casi nuevas', talles: variantes,
      atributos: [{ id: 'SIZE', valor: '', opciones: [] }, { id: 'COLOR', valor: '', opciones: [] }, { id: 'GENDER', valor: 'Hombre', opciones: [] }, { id: 'BRAND', valor: 'Adidas', opciones: [] }] } });
    const attr = (it, id) => it.attributes.find(a => a.id === id)?.value_name;
    const fotosDe = it => it.pictures.map(p => p.id);

    const variantes = [{ talle: '40', color: 'Rojo', fotos: [0] }, { talle: '40', color: 'Azul', fotos: [1, 2] }, { talle: '41', color: 'Rojo' }];
    let r = await llamar('/api/revisar', zapCuerpo(variantes));
    assert.equal(r.ok, true, JSON.stringify(r.errores));
    assert.deepEqual(validados.map(it => [attr(it, 'SIZE'), attr(it, 'COLOR'), fotosDe(it)]), [['40 AR', 'Rojo', ['f1']], ['40 AR', 'Azul', ['f2', 'f3']], ['41 AR', 'Rojo', ['f1', 'f2', 'f3']]]);
    assert.deepEqual(validados.map(it => attr(it, 'SIZE_GRID_ROW_ID')), ['426238:1', '426238:1', '426238:2']);
    assert.deepEqual(r.porTalle.map(t => [t.talle, t.color, t.ok]), [['40', 'Rojo', true], ['40', 'Azul', true], ['41', 'Rojo', true]]);
    r = await llamar('/api/publicar', zapCuerpo(variantes));
    assert.equal(r.status, 200);
    assert.deepEqual(creados.map(it => [attr(it, 'COLOR'), fotosDe(it)]), [['Rojo', ['f1']], ['Azul', ['f2', 'f3']], ['Rojo', ['f1', 'f2', 'f3']]]);
    assert.deepEqual(r.items.map(i => [i.talle, i.color]), [['40', 'Rojo'], ['40', 'Azul'], ['41', 'Rojo']]);

    validados.length = 0;
    r = await llamar('/api/revisar', zapCuerpo([{ talle: '99', color: 'Rojo' }, { talle: '40', color: 'Azul' }]));
    assert.equal(r.ok, false);
    assert.match(r.errores[0], /^Talle 99 · Rojo: El talle «99» no está en la guía/);

    const antes = llamadas.filter(l => l === 'POST /items/validate').length;
    r = await llamar('/api/revisar', zapCuerpo([{ talle: '40', color: 'Rojo', fotos: [5] }]));
    assert.equal(r.status, 400);
    assert.match(r.error, /La foto 6 de talle 40 · Rojo no existe: la publicación tiene 3/);
    assert.equal(llamadas.filter(l => l === 'POST /items/validate').length, antes);
    // la foto inexistente en la SEGUNDA variante también frena antes de validar la primera
    r = await llamar('/api/revisar', zapCuerpo([{ talle: '40', color: 'Rojo' }, { talle: '41', color: 'Rojo', fotos: [9] }]));
    assert.equal(r.status, 400);
    assert.equal(llamadas.filter(l => l === 'POST /items/validate').length, antes, 'no se validó ni la primera');
    r = await llamar('/api/publicar', zapCuerpo([{ talle: '40', color: 'Rojo' }, { talle: '41', color: 'Rojo', fotos: [9] }]));
    assert.equal(r.status, 400);
    assert.equal(creados.length, 3, 'y no se publicó nada nuevo');

    validados.length = 0;
    creados.length = 0;
    const buscadas = llamadas.filter(l => l === 'POST /catalog/charts/search').length;
    const taladro = variantes => ({ fotos, publicacion: { titulo: 'Taladro percutor', categoria: 'MLA5232', precio: 45000, condicion: 'usado', cantidad: 2, tipoPublicacion: 'gold_special',
      envio: 'retiro', descripcion: 'Anda bien', talles: variantes, atributos: [{ id: 'COLOR', valor: '', opciones: [] }] } });
    const solo = [{ color: 'Naranja', cantidad: 3 }, { color: 'Negro', fotos: [1] }];
    r = await llamar('/api/revisar', taladro(solo));
    assert.equal(r.ok, true, JSON.stringify(r.errores));
    assert.deepEqual(validados.map(it => [attr(it, 'COLOR'), it.available_quantity, fotosDe(it)]), [['Naranja', 3, ['f1', 'f2', 'f3']], ['Negro', 2, ['f2']]]);
    assert.equal(llamadas.filter(l => l === 'POST /catalog/charts/search').length, buscadas, 'sin SIZE no se busca guía');
    r = await llamar('/api/publicar', taladro(solo));
    assert.equal(r.status, 200);
    assert.deepEqual(r.items.map(i => [i.talle, i.color]), [[null, 'Naranja'], [null, 'Negro']]);
    assert.equal(creados.length, 2);
    assert.ok(!llamadas.some(l => /^(POST|PUT|DELETE|PATCH) \/catalog\/charts(?!\/search)/.test(l)));
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test('resumenRegistro guarda el color de cada ítem publicado (y nada si no hay)', () => {
  const r = resumenRegistro({ id: 'b', estado: 'publicada', ml: { id: 'MLA1', items: [{ talle: '40', color: 'Rojo', id: 'MLA1' }, { talle: null, color: 'Azul', id: 'MLA2' }, { talle: '41', id: 'MLA3' }] } });
  assert.deepEqual(r.mlItems, [{ talle: '40', color: 'Rojo', id: 'MLA1' }, { talle: null, color: 'Azul', id: 'MLA2' }, { talle: '41', id: 'MLA3' }]);
});

/* ---------- atributos condicionales ---------- */

test('leerCondicionales: entiende las formas razonables y descarta lo que no parece un id de atributo', () => {
  assert.deepEqual(leerCondicionales({ required_attributes: [{ id: 'GTIN' }, { id: 'MODEL' }, 'BRAND'] }), ['GTIN', 'MODEL', 'BRAND']);
  assert.deepEqual(leerCondicionales({ attributes: [{ id: 'SIZE', name: 'Talle' }] }), ['SIZE']);
  assert.deepEqual(leerCondicionales({ conditional_required: ['COLOR', 'COLOR', 'EMPTY_GTIN_REASON'] }), ['COLOR', 'EMPTY_GTIN_REASON'], 'sin repetidos');
  assert.deepEqual(leerCondicionales([{ id: 'GENDER' }, 'MAIN_COLOR']), ['GENDER', 'MAIN_COLOR']);
  for (const raro of [null, undefined, 'x', 42, {}, { required_attributes: 'GTIN' }, { attributes: [null, 5, {}, { id: 7 }, { id: 'minuscula' }, { id: 'CON ESPACIO' }, '', 'A'] }])
    assert.deepEqual(leerCondicionales(raro), [], JSON.stringify(raro));
});

/* Respuestas REALES de los endpoints públicos de ML, pedidas sin token el 15/11/2026 (tools/sonda-publica.mjs). */
const publico = JSON.parse(readFileSync(new URL('./fixtures/publico-ml.json', import.meta.url)));

test('leerCondicionales con las respuestas reales de ML: required_attributes con { id, name }, y vacío cuando ya está cargado', () => {
  assert.equal(publico.sinCredenciales, true, 'el fixture se pidió sin cuenta ni token');
  assert.ok(publico.condicionales.length >= 4);
  for (const c of publico.condicionales) assert.equal(c.status, 200, `${c.categoria}: ML contesta 200 sin token`);
  const real = publico.condicionales.find(c => c.categoria === 'MLA5232' && c.enviado.attributes.length === 1);
  assert.deepEqual(Object.keys(real.respuesta).sort(), ['callbacks', 'required_attributes', 'status'], 'forma confirmada');
  assert.deepEqual(real.respuesta.required_attributes[0], { id: 'GTIN', name: 'Código universal de producto' });
  assert.deepEqual(leerCondicionales(real.respuesta), ['GTIN']);
  // sin atributos cargados, o con el GTIN ya cargado, no pide nada más
  const sinNada = publico.condicionales.find(c => c.categoria === 'MLA5232' && c.enviado.attributes.length === 0);
  assert.deepEqual(leerCondicionales(sinNada.respuesta), []);
  const conGtin = publico.condicionales.find(c => c.enviado.attributes.some(a => a.id === 'GTIN'));
  assert.deepEqual(leerCondicionales(conGtin.respuesta), []);
  // en moda (con marca y género) pide el GTIN, igual que en herramientas
  const moda = publico.condicionales.find(c => c.categoria === 'MLA109027' && c.enviado.attributes.some(a => a.id === 'GENDER'));
  assert.deepEqual(leerCondicionales(moda.respuesta), ['GTIN']);
});

test('COLOR existe con valores en las categorías de moda reales y llega a la app como atributo requerido con opciones', () => {
  const ids = Object.keys(publico.categorias);
  assert.ok(ids.length >= 3);
  for (const id of ids) {
    const cat = publico.categorias[id];
    assert.equal(cat.estadoAtributos, 200, `${id}: los atributos son públicos`);
    assert.ok(cat.COLOR && cat.COLOR.values.length >= 40, `${id} (${cat.nombre}): COLOR con valores`);
    assert.ok(cat.COLOR.tags.allow_variations, `${id}: el color admite variantes`);
    const color = elegirAtributos([cat.COLOR], 'nuevo').find(a => a.id === 'COLOR');
    assert.ok(color, `${id}: COLOR no se descarta`);
    assert.equal(color.requerido, true);
    assert.equal(color.opciones.length, cat.COLOR.values.length, `${id}: la lista de colores sale completa`);
    assert.ok(color.opciones.every(o => o.id && o.nombre));
    // un color escrito en minúscula y sin acento se resuelve contra la lista real
    const elegido = color.opciones[0];
    const attr = atributoParaML({ ...color, opciones: color.opciones }, elegido.nombre.toLowerCase());
    assert.deepEqual(attr, { id: 'COLOR', value_id: elegido.id, value_name: elegido.nombre });
  }
});

await testA('Worker: /api/condicionales consulta a ML solo para leer, tolera cualquier fallo y no vuelve a preguntar si no existe', async () => {
  const { default: worker } = await import('./worker.js');
  const llamadas = [];
  const cuerpos = [];
  let respuesta = { status: 200, cuerpo: { required_attributes: [{ id: 'GTIN' }, { id: 'MODEL' }] } };
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    llamadas.push(`${init.method || 'GET'} ${ruta}`);
    if (init.body) cuerpos.push(JSON.parse(init.body));
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/categories/MLA5232/attributes/conditional') return r(respuesta.status, respuesta.cuerpo);
    if (ruta === '/categories/MLA777/attributes/conditional') return r(404, { message: 'no existe' });
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 1, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async cuerpo => {
      const res = await worker.fetch(new Request('https://w.test/api/condicionales', { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: res.status, ...(await res.json()) };
    };
    const atributos = [{ id: 'BRAND', valor: 'Black+Decker', opciones: [] }, { id: 'COLOR', valor: 'naranja', opciones: [{ id: '52005', nombre: 'Naranja' }] }, { id: 'MODEL', valor: '  ', opciones: [] }];

    let r = await llamar({ categoria: 'MLA5232', atributos });
    assert.equal(r.status, 200);
    assert.deepEqual([r.disponible, r.requeridos], [true, ['GTIN', 'MODEL']]);
    assert.deepEqual(cuerpos[0], { attributes: [{ id: 'BRAND', value_name: 'Black+Decker' }, { id: 'COLOR', value_id: '52005', value_name: 'Naranja' }] }, 'solo lo cargado, con el id de la opción');
    // un 400 o un 500 de ML: disponible false, sin error, y se vuelve a preguntar la próxima
    for (const status of [400, 403, 429, 500]) {
      respuesta = { status, cuerpo: { message: 'x' } };
      r = await llamar({ categoria: 'MLA5232', atributos });
      assert.deepEqual([r.status, r.disponible, r.requeridos], [200, false, []], `status ${status}`);
    }
    respuesta = { status: 200, cuerpo: { required_attributes: [{ id: 'SIZE' }] } };
    assert.deepEqual((await llamar({ categoria: 'MLA5232', atributos })).requeridos, ['SIZE'], 'tras un fallo pasajero sigue preguntando');
    // un 404 (no existe para esa categoría): se recuerda y no se vuelve a llamar
    r = await llamar({ categoria: 'MLA777', atributos });
    assert.deepEqual([r.disponible, r.estado], [false, 404]);
    const antes = llamadas.length;
    r = await llamar({ categoria: 'MLA777', atributos });
    assert.equal(r.disponible, false);
    assert.equal(llamadas.length, antes, 'no vuelve a preguntar');
    // categoría inválida: 400 y no llama a nadie
    r = await llamar({ categoria: '../etc', atributos });
    assert.equal(r.status, 400);
    assert.equal(llamadas.length, antes);
    // todo lo que se llamó es a ese endpoint (solo lectura de reglas: nada más)
    assert.ok(llamadas.every(l => /^POST \/categories\/MLA(5232|777)\/attributes\/conditional$/.test(l)), llamadas.join(' | '));
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

/* ---------- escáner de código de barras (parte pura del front) ---------- */

test('gtinValidoApp (front) responde igual que gtinValido (Worker) y gtinDeLectura limpia lo leído', () => {
  const casos = ['7790895000997', '036000291452', '96385074', '779 0895 000997', '7790895000998', '12345', '', null, undefined, '7790895-000997', '00012345678905', '123456789012345', 'abcdefgh', '7790895000997x'];
  let semilla = 12345;
  const azar = () => (semilla = (semilla * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (const largo of [8, 12, 13, 14]) for (let i = 0; i < 300; i++) casos.push(Array.from({ length: largo }, () => Math.floor(azar() * 10)).join(''));
  for (const c of casos) assert.equal(front.gtinValidoApp(c), gtinValido(c), `caso ${c}`);
  assert.equal(front.gtinDeLectura(' 7790895000997 '), '7790895000997');
  assert.equal(front.gtinDeLectura('779 0895 000997'), '7790895000997');
  assert.equal(front.gtinDeLectura('7790895000998'), '');
  assert.equal(front.gtinDeLectura('hola'), '');
  assert.equal(front.gtinDeLectura(null), '');
});

test('acumularLectura: vale con 2 lecturas seguidas iguales y válidas; una inválida o distinta corta la racha', () => {
  const a = front.acumularLectura;
  let e = a(null, '7790895000997');
  assert.deepEqual(e, { ultimo: '7790895000997', veces: 1, listo: '' }, 'una sola no alcanza');
  e = a(e, '7790895000997');
  assert.deepEqual(e, { ultimo: '7790895000997', veces: 2, listo: '7790895000997' });
  e = a(e, '7790895000997');
  assert.equal(e.listo, '7790895000997', 'sigue valiendo');
  // una lectura inválida en el medio corta la racha
  e = a(a(null, '7790895000997'), '7790895000998');
  assert.deepEqual(e, { ultimo: '', veces: 0, listo: '' });
  e = a(e, '7790895000997');
  assert.equal(e.listo, '', 'vuelve a empezar');
  // otro código válido distinto: arranca de nuevo en 1
  e = a(a(null, '7790895000997'), '036000291452');
  assert.deepEqual(e, { ultimo: '036000291452', veces: 1, listo: '' });
  // se puede pedir otro número de lecturas
  assert.equal(a(a(null, '96385074', 3), '96385074', 3).listo, '');
  assert.equal(a(a(a(null, '96385074', 3), '96385074', 3), '96385074', 3).listo, '96385074');
  assert.deepEqual(a(undefined, 'xx'), { ultimo: '', veces: 0, listo: '' });
});

/* ---------- importar de MercadoLibre: el Worker con ML y KV simulados ---------- */

const { agruparItems, registroImportado, fichaImportable } = await import('./importacion.js');
const { MAX_HISTORIAL } = await import('./logica.js');
const ImportarML = createRequire(import.meta.url)('../importar.js');

const itemML = (n, extra = {}) => ({
  id: `MLA${100000000 + n}`, seller_id: 1, title: `Producto ${n}`, category_id: 'MLA5232', price: 1000 + n, available_quantity: 2, sold_quantity: 0,
  status: 'active', sub_status: [], condition: 'used', listing_type_id: 'gold_special', date_created: '2025-03-04T10:00:00.000Z',
  permalink: `https://articulo.mercadolibre.com.ar/MLA-${100000000 + n}`, thumbnail: `http://http2.mlstatic.com/D_${n}-I.jpg`,
  pictures: [{ id: `F${n}`, url: `http://http2.mlstatic.com/D_${n}-O.jpg`, secure_url: `https://http2.mlstatic.com/D_${n}-O.jpg` }],
  attributes: [{ id: 'BRAND', name: 'Marca', value_name: 'Acme' }], shipping: { mode: 'not_specified', local_pick_up: true }, sale_terms: [], ...extra
});
const zapa = (n, talle, extra = {}) => itemML(n, { title: `Zapatillas Acme ${talle}`, family_name: 'Zapatillas Acme', category_id: 'MLA109027',
  attributes: [{ id: 'BRAND', value_name: 'Acme' }, { id: 'SIZE', name: 'Talle', value_name: String(talle) }], ...extra });

/**
 * Corre `fn` con el Worker real contra un MercadoLibre de mentira. `items`: lo que tiene la cuenta, en el orden de la búsqueda.
 * `falla(ruta)` puede devolver { status, cuerpo } para romper un pedido. Cada respuesta trae los pedidos de esa invocación.
 */
async function conML({ items = [], falla = () => null, kv = fakeKV(), sinToken = false } = {}, fn) {
  const { default: worker } = await import('./worker.js');
  const pedidos = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    pedidos.push(`${init.method || 'GET'} ${ruta}`);
    const dar = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    const rota = falla(ruta);
    if (rota) return dar(rota.status, rota.cuerpo ?? { message: 'error simulado' });
    const u = new URL(ruta, 'https://x');
    if (ruta === '/users/me') return dar(200, { id: 1, nickname: 'prueba', tags: ['user_product_seller'] });
    if (u.pathname === '/users/1/items/search') {
      const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'));
      return dar(200, { seller_id: '1', results: items.slice(offset, offset + limit).map(i => i.id), paging: { total: items.length, offset, limit } });
    }
    if (u.pathname === '/items' && u.searchParams.has('ids')) {
      const ids = u.searchParams.get('ids').split(',');
      if (ids.length > 20) return dar(400, { message: 'maximum 20 ids' });
      return dar(200, ids.map(id => { const i = items.find(x => x.id === id); return i ? { code: 200, body: i } : { code: 404, body: { message: `Item with id ${id} not found` } }; }));
    }
    let m;
    if ((m = /^\/items\/(MLA\d+)\/description$/.exec(u.pathname))) return dar(200, { plain_text: `Descripción de ${m[1]}` });
    if ((m = /^\/categories\/(\w+)$/.exec(u.pathname))) return dar(200, { id: m[1], name: 'Cat', path_from_root: [{ name: 'Raíz' }, { name: m[1] }], settings: { max_title_length: 60 } });
    if (/^\/categories\/\w+\/attributes$/.test(u.pathname)) return dar(200, [
      { id: 'BRAND', name: 'Marca', value_type: 'string', tags: { required: true } },
      { id: 'SIZE', name: 'Talle', value_type: 'string', tags: { variation_attribute: true } },
      { id: 'INTERNO', name: 'Interno', value_type: 'string', tags: { read_only: true } }
    ]);
    if (u.pathname === '/my/received_questions/search') return dar(200, { questions: [] });
    if (u.pathname === '/visits/items') return dar(200, { [u.searchParams.get('ids')]: 3 });
    return dar(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    if (!sinToken) await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 1, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo, metodo) => {
      pedidos.length = 0;
      const r = await worker.fetch(new Request(`https://w.test${ruta}`, { method: metodo || (cuerpo ? 'POST' : 'GET'), body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env);
      return { status: r.status, ...(await r.json()), pedidos: [...pedidos] };
    };
    await fn({ llamar, kv, env });
  } finally {
    globalThis.fetch = original;
  }
}
const guardarReg = (llamar, id, ml, estado = 'publicada') => llamar(`/api/registros/${id}`, { publicacion: { titulo: id, precio: 10 }, estado, ...(ml ? { ml } : {}) }, 'PUT');
const fotoKV = kv => JSON.stringify([...kv.datos].filter(([k]) => k !== 'ml:tokens').sort(([a], [b]) => a.localeCompare(b)));
const leerKV = (kv, k) => JSON.parse(kv.datos.get(k));

await testA('/api/importables: excluye todo lo que ya está en algún registro (talles, índice viejo, caídos del índice) y las eliminadas; en ML solo lee', async () => {
  const items = [itemML(1), itemML(2), itemML(3), itemML(4), itemML(5), itemML(6), itemML(7, { status: 'closed', sub_status: ['deleted'] }), itemML(8, { status: 'paused' }), itemML(9)];
  await conML({ items }, async ({ llamar, kv }) => {
    await guardarReg(llamar, 'registro-simple', { id: 'MLA100000001' });
    await guardarReg(llamar, 'registro-talles', { id: 'MLA100000002', items: [{ talle: '40', id: 'MLA100000002' }, { talle: '41', id: 'MLA100000003' }] });
    // índice viejo: ni mlId ni mlItems anotados
    await guardarReg(llamar, 'registro-viejo', { id: 'MLA100000004', items: [{ talle: '1', id: 'MLA100000004' }, { talle: '2', id: 'MLA100000005' }] });
    await kv.put('regs', JSON.stringify(leerKV(kv, 'regs').map(r => { if (r.id !== 'registro-viejo') return r; const { mlId, mlItems, ...viejo } = r; return viejo; })));
    // caído del índice por el tope, pero guardado (y dos más, para que el listado de KV tenga varias páginas)
    for (const [id, ml] of [['zz-caido-del-indice', { id: 'MLA100000006' }], ['aa-caido-otro-1', null], ['aa-caido-otro-2', null]]) await kv.put(`reg:${id}`, JSON.stringify({ id, ml }));
    const r = await llamar('/api/importables');
    assert.equal(r.status, 200, r.error);
    assert.deepEqual(r.publicaciones.map(p => p.id), ['MLA100000008', 'MLA100000009']);
    assert.equal(r.siguiente, null);
    assert.deepEqual(r.publicaciones[0], { id: 'MLA100000008', titulo: 'Producto 8', precio: 1008, estado: 'pausada', miniatura: 'https://http2.mlstatic.com/D_8-I.jpg',
      permalink: 'https://articulo.mercadolibre.com.ar/MLA-100000008', familia: null, talle: null, color: null });
    assert.ok(r.pedidos.every(p => p.startsWith('GET ')), r.pedidos.join('\n'));
    assert.ok(!r.pedidos.some(p => p.includes('MLA100000003')), 'lo excluido ni se pide');
  });
});

await testA('/api/importables: pagina la búsqueda, pide de a 20, no pasa de 50 pedidos y no repite ni saltea', async () => {
  const items = Array.from({ length: 95 }, (_, i) => itemML(i + 1));
  await conML({ items }, async ({ llamar }) => {
    const vistos = [];
    let desde = 0, vueltas = 0;
    do {
      const r = await llamar(`/api/importables?desde=${desde}`);
      assert.equal(r.status, 200, r.error);
      assert.ok(r.pedidos.length <= 45, `${r.pedidos.length} pedidos`);
      for (const p of r.pedidos.filter(p => p.includes('/items?ids='))) assert.ok(/ids=([^&]+)/.exec(p)[1].split(',').length <= 20);
      vistos.push(...r.publicaciones.map(p => p.id));
      desde = r.siguiente; vueltas++;
    } while (desde !== null && vueltas < 10);
    assert.deepEqual(vistos, items.map(i => i.id));
    assert.equal(vueltas, 3);
  });
  // Casi todo ya está en el historial (una nueva cada 40): un pedido gasta su parte y dice dónde seguir sin haber juntado muchas.
  const muchas = Array.from({ length: 1000 }, (_, i) => itemML(i + 1));
  const kv = fakeKV();
  await kv.put('regs', JSON.stringify([{ id: 'registro-gigante', estado: 'publicada', mlId: muchas[1].id, mlItems: muchas.filter((_, i) => i % 40).map(i => ({ id: i.id })) }]));
  await conML({ items: muchas, kv }, async ({ llamar }) => {
    const r = await llamar('/api/importables');
    assert.ok(r.pedidos.length <= 30, `${r.pedidos.length} pedidos`);
    assert.equal(r.publicaciones.length, r.siguiente / 40);
    assert.ok(r.siguiente > 0 && r.siguiente < 1000, String(r.siguiente));
  });
  // El tope de la búsqueda común de ML: no se pide más allá de 1000 y se avisa.
  const demasiadas = Array.from({ length: 1100 }, (_, i) => itemML(i + 1));
  await conML({ items: demasiadas }, async ({ llamar }) => {
    const r = await llamar('/api/importables?desde=960');
    assert.equal(r.publicaciones.length, 40);
    assert.deepEqual([r.siguiente, r.tope], [null, true]);
    assert.ok(r.pedidos[0].includes('offset=960&limit=40'), r.pedidos[0]);
  });
});

await testA('/api/importables: errores claros (ML contesta error, sin cuenta) y una tanda caída no tapa las demás', async () => {
  const items = Array.from({ length: 30 }, (_, i) => itemML(i + 1));
  await conML({ items, falla: r => (r.includes('/items/search') ? { status: 500, cuerpo: { message: 'se cayó la búsqueda' } } : null) }, async ({ llamar }) => {
    const r = await llamar('/api/importables');
    assert.equal(r.status, 500);
    assert.match(r.error, /se cayó la búsqueda/);
  });
  await conML({ items, falla: r => (r.includes('/items?ids=MLA100000001,') ? { status: 503 } : null) }, async ({ llamar }) => {
    const r = await llamar('/api/importables');
    assert.equal(r.status, 200);
    assert.equal(r.publicaciones.length, 10, 'la segunda tanda salió');
    assert.equal(r.fallaron.length, 20);
  });
  await conML({ items, falla: r => (r.includes('/items?ids=') ? { status: 503, cuerpo: { message: 'no disponible' } } : null) }, async ({ llamar }) => {
    const r = await llamar('/api/importables');
    assert.equal(r.status, 502, 'si no vino ninguna no se puede decir "no hay nada"');
    assert.match(r.error, /no disponible/);
  });
  await conML({ items, sinToken: true }, async ({ llamar }) => {
    const r = await llamar('/api/importables');
    assert.equal(r.status, 409);
    assert.deepEqual(r.pedidos, []);
  });
  await conML({ items: [] }, async ({ llamar }) => {
    const r = await llamar('/api/importables');
    assert.deepEqual([r.status, r.publicaciones, r.siguiente], [200, [], null]);
  });
});

await testA('/api/importar: un registro publicado por publicación, con la forma de la app; historial, seguimiento y copia los entienden', async () => {
  const simple = itemML(1, { shipping: { mode: 'me2', local_pick_up: true, free_shipping: false }, condition: 'new', listing_type_id: 'gold_pro',
    sale_terms: [{ id: 'WARRANTY_TYPE', value_name: 'Garantía del vendedor' }],
    attributes: [{ id: 'BRAND', value_name: 'Acme' }, { id: 'INTERNO', value_name: 'x' }, { id: 'SELLER_PACKAGE_WEIGHT', value_name: '1500 g' }, { id: 'SELLER_PACKAGE_LENGTH', value_name: '40 cm' },
      { id: 'SELLER_PACKAGE_WIDTH', value_name: '30 cm' }, { id: 'SELLER_PACKAGE_HEIGHT', value_name: '15 cm' }] });
  const items = [simple, zapa(2, 41), zapa(3, 40, { price: 2000, available_quantity: 5 }), zapa(4, 39, { status: 'closed', available_quantity: 0 })];
  await conML({ items }, async ({ llamar, kv }) => {
    await guardarReg(llamar, 'borrador-previo', null, 'borrador');
    await kv.put('seguimiento', '{"registros":{}}');
    const r = await llamar('/api/importar', { ids: items.map(i => i.id) });
    assert.equal(r.status, 200, r.error);
    assert.ok(r.pedidos.every(p => p.startsWith('GET ')), 'en ML solo se lee');
    assert.deepEqual(r.importadas.map(i => i.id), ['ml-MLA100000001', 'ml-MLA100000003']);
    assert.deepEqual([r.fallaron, r.pendientes, r.yaEstaban, r.sinDescripcion], [[], [], [], []]);
    assert.equal(kv.datos.has('seguimiento'), false, 'se tira el caché');

    const a = leerKV(kv, 'reg:ml-MLA100000001');
    assert.equal(a.estado, 'publicada');
    assert.equal(a.creado, '2025-03-04T10:00:00.000Z');
    assert.equal(a.thumb, 'https://http2.mlstatic.com/D_1-I.jpg');
    assert.deepEqual(a.fotos, [{ id: 'F1', dataUrl: 'https://http2.mlstatic.com/D_1-O.jpg' }]);
    assert.deepEqual(a.ml, { id: 'MLA100000001', permalink: simple.permalink });
    const p = a.publicacion;
    assert.deepEqual([p.titulo, p.precio, p.cantidad, p.categoria, p.condicion, p.descripcion, p.tipoPublicacion, p.envio, p.retiroTambien, p.garantia, p.garantiaTiempo, p.talles],
      ['Producto 1', 1001, 2, 'MLA5232', 'nuevo', 'Descripción de MLA100000001', 'gold_pro', 'me2', true, 'Garantía del vendedor', '30 días', []]);
    assert.deepEqual(p.paquete, { pesoG: '1500', largoCm: '40', anchoCm: '30', altoCm: '15' });
    assert.equal(p.atributos.find(x => x.id === 'BRAND').valor, 'Acme');
    assert.ok(!p.atributos.some(x => x.id === 'INTERNO' || x.id.startsWith('SELLER_PACKAGE')), 'ni de solo lectura ni del paquete');
    assert.equal(p.categoriaDatos.nombre, 'Raíz › MLA5232');
    assert.equal(a.analisis.categoria.id, 'MLA5232');
    assert.deepEqual(a.analisis.categorias, [{ id: 'MLA5232', nombre: 'Raíz › MLA5232' }]);
    assert.equal(a.analisis.propuesta.titulo, 'Producto 1');
    // lo que se copia con "hacer otra igual" arma un ítem que se puede mandar a revisar
    assert.deepEqual(faltantes({ ...p, fotos: ['x'] }), []);
    assert.equal(armarItem({ ...p, fotos: ['x'] }, { userProducts: true }).family_name, 'Producto 1');

    // la familia: un solo registro, primero las que están en venta, ordenadas por talle
    const f = leerKV(kv, 'reg:ml-MLA100000003');
    assert.equal(f.publicacion.titulo, 'Zapatillas Acme');
    assert.equal(f.publicacion.precio, 2000);
    assert.deepEqual(f.ml.items.map(i => [i.talle, i.id, i.estado]), [['40', 'MLA100000003', 'active'], ['41', 'MLA100000002', 'active'], ['39', 'MLA100000004', 'closed']]);
    assert.equal(f.ml.id, 'MLA100000003');
    assert.deepEqual(f.publicacion.talles, [{ talle: '40', cantidad: 5, fotos: [0] }, { talle: '41', cantidad: 2, precio: 1002, fotos: [1] }, { talle: '39', cantidad: 1, precio: 1004, fotos: [2] }]);
    assert.ok(f.publicacion.atributos.some(x => x.id === 'SIZE'), 'sin SIZE la revisión no muestra los talles');

    const lista = (await llamar('/api/registros')).registros;
    assert.deepEqual(lista.map(x => x.id), ['ml-MLA100000001', 'ml-MLA100000003', 'borrador-previo']);
    assert.deepEqual(lista[1].mlItems.map(i => i.id), f.ml.items.map(i => i.id));
    assert.deepEqual(lista[0], { ...resumenRegistro(a), mlItems: null });
    assert.equal(itemsDeRegistro(lista[0]).length, 1);
    const seg = (await llamar('/api/seguimiento?forzar=1')).registros;
    assert.equal(seg['ml-MLA100000001'].estado, 'activa');
    assert.equal(seg['ml-MLA100000003'].talles.length, 3);
    assert.deepEqual((await llamar('/api/importables')).publicaciones, [], 'ya no se ofrecen');
  });
});

await testA('/api/importar: dos veces no cambia nada, nunca pisa un registro y rechaza lo ajeno, lo eliminado y los ids raros', async () => {
  const items = [itemML(1), itemML(2), itemML(3, { seller_id: 999 }), itemML(4, { status: 'closed', sub_status: ['deleted'] }), itemML(5)];
  const kv = fakeKV();
  await conML({ items, kv }, async ({ llamar }) => {
    await guardarReg(llamar, 'de-la-app-0001', { id: 'MLA100000002' });
    const original = kv.datos.get('reg:de-la-app-0001');
    const r = await llamar('/api/importar', { ids: [...items.map(i => i.id), 'MLA100000777', '../x', items[0].id] });
    assert.equal(r.status, 200, r.error);
    assert.deepEqual(r.importadas.map(i => i.ids), [['MLA100000001'], ['MLA100000005']], 'las que fallan no frenan a las demás');
    assert.deepEqual(r.yaEstaban, ['MLA100000002']);
    assert.deepEqual(r.fallaron.map(f => f.id).sort(), ['../x', 'MLA100000003', 'MLA100000004', 'MLA100000777']);
    assert.match(r.fallaron.find(f => f.id === 'MLA100000003').error, /no es de tu cuenta/i);
    assert.match(r.fallaron.find(f => f.id === 'MLA100000777').error, /not found/);
    assert.ok(!r.pedidos.some(p => p.includes('..')), 'un id raro no llega a la URL');
    assert.equal(kv.datos.get('reg:de-la-app-0001'), original);

    // lo editado después de importar se conserva
    await llamar('/api/registros/ml-MLA100000001', { publicacion: { titulo: 'Editado', precio: 5 } }, 'PUT');
    await llamar('/api/importables');   // la app siempre lista antes: ahí queda anotado el detalle de talles de lo guardado
    const antes = fotoKV(kv);
    const otra = await llamar('/api/importar', { ids: ['MLA100000001', 'MLA100000002', 'MLA100000005'] });
    assert.deepEqual(otra.importadas, []);
    assert.equal(otra.yaEstaban.length, 3);
    assert.equal(fotoKV(kv), antes);
    assert.ok(!otra.pedidos.some(p => p.includes('/items')), 'ni se vuelven a pedir');
    assert.equal((await llamar('/api/importar', { ids: [] })).status, 400);
    assert.equal((await llamar('/api/importar', { ids: Array.from({ length: 201 }, (_, i) => `MLA${200000000 + i}`) })).status, 400);
  });
  // un registro con ese id que no dice sus ids de ML tampoco se pisa
  const suyo = JSON.stringify({ id: 'ml-MLA100000001', nota: 'mío' });
  const kv2 = fakeKV();
  await kv2.put('reg:ml-MLA100000001', suyo);
  await conML({ items, kv: kv2 }, async ({ llamar }) => {
    const x = await llamar('/api/importar', { ids: ['MLA100000001'] });
    assert.deepEqual([x.importadas, x.yaEstaban], [[], ['MLA100000001']]);
    assert.equal(kv2.datos.get('reg:ml-MLA100000001'), suyo);
  });
});

await testA('/api/importar: sin descripción o sin categoría se importa igual y se informa', async () => {
  const items = [itemML(1), itemML(2)];
  const falla = r => (r === '/items/MLA100000001/description' ? { status: 404 } : r.startsWith('/categories/') ? { status: 500 } : null);
  await conML({ items, falla }, async ({ llamar, kv }) => {
    const r = await llamar('/api/importar', { ids: items.map(i => i.id) });
    assert.equal(r.importadas?.length, 2);
    assert.deepEqual(r.sinDescripcion, ['ml-MLA100000001']);
    const a = leerKV(kv, 'reg:ml-MLA100000001');
    assert.equal(a.publicacion.descripcion, '');
    assert.equal(a.publicacion.categoriaDatos.nombre, 'MLA5232');
    assert.ok(a.publicacion.atributos.some(x => x.id === 'BRAND' && x.valor === 'Acme'));
    assert.equal(leerKV(kv, 'reg:ml-MLA100000002').publicacion.descripcion, 'Descripción de MLA100000002');
  });
});

await testA('/api/importar y /api/seguimiento: no pasan de 50 pedidos; lo que no entra vuelve en pendientes, con las familias enteras', async () => {
  const sueltas = Array.from({ length: 60 }, (_, i) => itemML(i + 1, { category_id: `MLA${3000 + i}` }));
  const familia = Array.from({ length: 6 }, (_, i) => zapa(500 + i, 35 + i));
  const items = [...sueltas, ...familia];
  await conML({ items }, async ({ llamar, kv }) => {
    let pedidas = 0;
    const r = await ImportarML.importarEnTandas(items.map(i => i.id), async ids => {
      const x = await llamar('/api/importar', { ids });
      assert.equal(x.status, 200, x.error);
      assert.ok(x.pedidos.length <= 45, `${x.pedidos.length} pedidos en una invocación`);
      pedidas++;
      return x;
    });
    assert.ok(pedidas > 1);
    assert.deepEqual(r.fallaron, []);
    assert.equal(r.importadas.length, 61);
    assert.equal(leerKV(kv, 'regs').length, 61);
    assert.equal(leerKV(kv, 'reg:ml-MLA100000500').ml.items.length, 6);
    const s = await llamar('/api/seguimiento?forzar=1');
    assert.ok(s.pedidos.length <= 45, `${s.pedidos.length} pedidos en el seguimiento`);
    assert.equal(s.diagnostico.preguntas.estado, 200);
    assert.equal(Object.keys(s.registros).length, 61);
    // el peor caso: las dos vías de visitas fallan (dos pedidos por publicación) y las preguntas necesitan sus tres pedidos
    const peorML = r => (r.includes('visits') ? { status: 404 } : r.startsWith('/my/received_questions') ? { status: 403 }
      : r.startsWith('/questions/search') ? { status: 200, cuerpo: { questions: [] } } : null);
    await conML({ items, kv, falla: peorML }, async ({ llamar }) => {
      const peor = await llamar('/api/seguimiento?forzar=1');
      assert.ok(peor.pedidos.length <= 49, `${peor.pedidos.length} pedidos con las visitas caídas (queda uno para renovar el token)`);
      assert.equal(peor.diagnostico.preguntas.estado, 200);
    });
  });
});

await testA('/api/importar: no empuja nada fuera del historial; escribe el índice una vez y deshace si esa escritura falla', async () => {
  const items = [itemML(1), itemML(2), itemML(3)];
  const kv = fakeKV();
  const lleno = Array.from({ length: MAX_HISTORIAL - 2 }, (_, i) => ({ id: `viejo-${1000 + i}`, estado: 'borrador', mlId: null }));
  await kv.put('regs', JSON.stringify(lleno));
  await conML({ items, kv }, async ({ llamar }) => {
    kv.escrituras.length = 0;
    const r = await llamar('/api/importar', { ids: items.map(i => i.id) });
    assert.equal(r.importadas.length, 2);
    assert.deepEqual(r.fallaron.map(f => f.id), ['MLA100000003']);
    assert.match(r.fallaron[0].error, /historial está lleno/);
    assert.equal(kv.escrituras.filter(e => e.k === 'regs').length, 1);
    const idx = leerKV(kv, 'regs');
    assert.equal(idx.length, MAX_HISTORIAL);
    assert.ok(lleno.every(v => idx.some(x => x.id === v.id)), 'no se cayó ninguno');
  });
  const roto = fakeKV();
  const put = roto.put;
  roto.put = async function (k, v, o) { if (k === 'regs') throw new Error('429'); return put.call(this, k, v, o); };
  await conML({ items, kv: roto }, async ({ llamar }) => {
    const r = await llamar('/api/importar', { ids: [items[0].id] });
    assert.equal(r.status, 500);
    assert.deepEqual([...roto.datos.keys()].filter(k => k.startsWith('reg:')), [], 'sin registros escondidos');
  });
});

test('agruparItems: familia = mismo family_name y categoría con talle o color; repetidos de talle y color van aparte', () => {
  const ids = grupos => grupos.map(g => g.map(i => i.id.slice(-2)));
  assert.deepEqual(ids(agruparItems([zapa(10, 40), itemML(11), zapa(12, 41), zapa(13, 40), zapa(14, 40, { category_id: 'MLA1' })])),
    [['10', '12'], ['11'], ['13'], ['14']]);
  // la que está en venta se queda con la familia; la vieja cerrada del mismo talle va aparte
  assert.deepEqual(ids(agruparItems([zapa(10, 40, { status: 'closed' }), zapa(12, 41), zapa(13, 40)])), [['10'], ['13', '12']]);
  // sin talle ni color no hay variantes aunque compartan nombre
  const igual = n => itemML(n, { family_name: 'Silla' });
  assert.deepEqual(ids(agruparItems([igual(20), igual(21)])), [['20'], ['21']]);
  assert.equal(fichaImportable(igual(20)).familia, null);
  assert.equal(fichaImportable(zapa(10, 40)).familia, fichaImportable(zapa(12, 41, { family_name: '  zapatillas   ACME ' })).familia);
});

test('registroImportado: colores con fotos propias, tope de 6 fotos, envío, condición y paquete', () => {
  const pic = n => ({ id: `P${n}`, secure_url: `https://http2.mlstatic.com/P${n}.jpg` });
  const color = (n, c, fotos) => itemML(n, { family_name: 'Remera', attributes: [{ id: 'COLOR', value_name: c }, { id: 'ITEM_CONDITION', value_name: 'Reacondicionado' }], pictures: fotos.map(pic) });
  const r = registroImportado([color(1, 'Rojo', [1, 2, 3, 4]), color(2, 'Azul', [5, 6, 7, 8])]);
  assert.equal(r.fotos.length, 6);
  assert.deepEqual(r.publicacion.talles.map(v => [v.color, v.fotos]), [['Rojo', [0, 1, 2, 3]], ['Azul', [4, 5]]]);
  assert.equal(r.publicacion.condicion, 'reacondicionado');
  assert.equal(r.publicacion.envio, 'retiro');
  assert.equal(registroImportado([itemML(1, { shipping: { mode: 'me1' } })]).publicacion.envio, '');
  assert.deepEqual(registroImportado([itemML(1, { shipping: { mode: 'me2', dimensions: '15x30x40,1500' } })]).publicacion.paquete, { pesoG: '1500', largoCm: '40', anchoCm: '30', altoCm: '15' });
});

/* ---------- importar de MercadoLibre: el código REAL de importar.js ---------- */

test('importar (front): agrupa las familias en una fila, manda la que está en venta y describe la fila', () => {
  const p = (id, extra) => ({ id, titulo: `T ${id}`, precio: 100, estado: 'activa', miniatura: '', familia: null, talle: null, color: null, ...extra });
  const filas = ImportarML.agruparImportables([p('a', { familia: 'f', talle: '40', estado: 'vendida', precio: 90 }), p('b'), p('c', { familia: 'f', talle: '41', precio: 120, miniatura: 'https://m' }), p('b')]);
  assert.deepEqual(filas.map(f => f.ids), [['c', 'a'], ['b']]);
  assert.deepEqual([filas[0].titulo, filas[0].estado, filas[0].precio, filas[0].desde, filas[0].miniatura, filas[0].variantes], ['T c', 'activa', 90, true, 'https://m', ['41', '40']]);
  const d = { pesos: n => `$${n}`, ESTADOS: { activa: 'Activa' } };
  assert.equal(ImportarML.detalleDeFila(filas[0], d), 'desde $90 · Activa · 2 variantes: 41, 40');
  assert.equal(ImportarML.detalleDeFila(filas[1], d), '$100 · Activa');
  // La misma regla que el Worker: cada fila es un registro (el mismo talle repetido va aparte, y la que está en venta primero).
  const items = [zapa(10, 40, { status: 'closed' }), zapa(12, 41), itemML(11), zapa(13, 40)];
  const ordenar = grupos => grupos.map(g => [...g].sort()).sort();
  assert.deepEqual(ordenar(ImportarML.agruparImportables(items.map(fichaImportable)).map(f => f.ids)), ordenar(agruparItems(items).map(g => g.map(i => i.id))));
});

await testA('importar (front): importarEnTandas completa los pendientes, no gira en falso y no pierde lo hecho si se corta', async () => {
  const r = (extra = {}) => ({ importadas: [], yaEstaban: [], fallaron: [], sinDescripcion: [], pendientes: [], ...extra });
  const mandados = [];
  let x = await ImportarML.importarEnTandas(['a', 'b'], async ids => { mandados.push(ids); return mandados.length === 1 ? r({ importadas: [1], pendientes: ['b'] }) : r({ importadas: [2] }); });
  assert.deepEqual([mandados, x.importadas], [[['a', 'b'], ['b']], [1, 2]]);
  let veces = 0;
  x = await ImportarML.importarEnTandas(['a'], async () => { if (++veces > 5) throw new Error('gira'); return r({ pendientes: ['a'] }); });
  assert.equal(veces, 1);
  assert.deepEqual(x.fallaron.map(f => f.id), ['a']);
  await assert.rejects(ImportarML.importarEnTandas(['a'], async () => { throw new Error('sin red'); }), /sin red/);
  veces = 0;
  x = await ImportarML.importarEnTandas(['a', 'b'], async () => { if (veces++) throw new Error('se cortó'); return r({ importadas: [1], pendientes: ['b'] }); });
  assert.deepEqual([x.importadas, x.fallaron], [[1], [{ id: 'b', error: 'se cortó' }]]);
  assert.equal(ImportarML.textoImportacion(r({ importadas: [1, 2], yaEstaban: ['z'], fallaron: [{}], sinDescripcion: ['q'] })),
    '2 publicaciones importadas · 1 ya estaba en el historial · 1 sin descripción · 1 falló.');
  assert.equal(ImportarML.textoImportacion(r()), 'No se importó ninguna.');
});

await testA('importar (front): copiarFotos baja las de MercadoLibre, deja las propias y renumera las de cada talle si alguna se pierde', async () => {
  const fotos = [{ id: 'F1', dataUrl: 'https://m/1' }, { dataUrl: 'data:propia' }, { id: 'F3', dataUrl: 'https://m/3' }];
  const publicacion = { titulo: 't', talles: [{ talle: '40', fotos: [0] }, { talle: '41', fotos: [0, 2] }, { talle: '42' }] };
  const bien = await ImportarML.copiarFotos(fotos, publicacion, async u => `data:${u}`);
  assert.deepEqual(bien.fotos, [{ dataUrl: 'data:https://m/1' }, { dataUrl: 'data:propia' }, { dataUrl: 'data:https://m/3' }]);
  assert.deepEqual([bien.perdidas, bien.bajadas, bien.publicacion], [0, 2, publicacion]);
  const mal = await ImportarML.copiarFotos(fotos, publicacion, async u => { if (u.endsWith('1')) throw new Error('CORS'); return 'data:3'; });
  assert.deepEqual(mal.fotos, [{ dataUrl: 'data:propia' }, { dataUrl: 'data:3' }]);
  assert.equal(mal.perdidas, 1);
  assert.deepEqual(mal.publicacion.talles, [{ talle: '40' }, { talle: '41', fotos: [1] }, { talle: '42' }]);
  assert.deepEqual(publicacion.talles[0].fotos, [0], 'no muta el original');
  assert.deepEqual((await ImportarML.copiarFotos(undefined, undefined, async () => '')).fotos, []);
  const zona = { x: 0, y: 0.25, w: 1, h: 0.5 };
  assert.deepEqual((await ImportarML.copiarFotos([{ dataUrl: 'data:p', zona, id: 'F' }], undefined, async () => '')).fotos, [{ dataUrl: 'data:p', zona }], 'el margen blanco pasa a la copia');
});

/** El diálogo real con un DOM mínimo y una API que contesta lo que se le diga (o queda esperando). */
function montarImportar(respuestas) {
  const els = new Map();
  const crear = tag => ({ tag, hijos: [], textContent: '', className: '', replaceChildren(...h) { this.hijos = h; }, append(...h) { this.hijos.push(...h); } });
  const $ = id => { if (!els.has(id)) els.set(id, Object.assign(crear('x'), { hidden: false, disabled: false, checked: false, abierto: false, showModal() { this.abierto = true; }, close() { this.abierto = false; } })); return els.get(id); };
  const llamadas = [], toasts = [];
  let refrescos = 0;
  const d = ImportarML.crearImportador({ $, crear, toast: t => toasts.push(t), pesos: n => `$${n}`, ESTADOS: {}, alImportar: () => { refrescos++; },
    api: async (ruta, cuerpo) => { llamadas.push({ ruta, cuerpo }); const r = respuestas.shift(); const v = await (typeof r === 'function' ? r() : r); if (v instanceof Error) throw v; return v; } });
  const casillas = () => $('importml-lista').hijos.map(li => li.hijos[0].hijos[0]);
  return { d, $, llamadas, toasts, casillas, refrescos: () => refrescos };
}
const pubF = (id, extra = {}) => ({ id, titulo: `T ${id}`, precio: 100, estado: 'activa', miniatura: '', familia: null, talle: null, color: null, ...extra });
const pagina = (publicaciones, siguiente = null) => ({ publicaciones, siguiente, tope: false, fallaron: [] });
const hecho = (ids, extra = {}) => ({ importadas: ids.map(id => ({ id: `ml-${id}`, ids: [id] })), yaEstaban: [], fallaron: [], pendientes: [], sinDescripcion: [], ...extra });

await testA('importar (diálogo): lista, "Ver más", elegir todas, importa lo elegido, cierra y refresca el historial', async () => {
  const m = montarImportar([pagina([pubF('a'), pubF('b', { familia: 'f', talle: '40' })], 40), pagina([pubF('c', { familia: 'f', talle: '41' }), pubF('d')]), hecho(['a', 'b', 'c', 'd'])]);
  await m.d.abrir();
  assert.equal(m.$('importml').abierto, true);
  assert.equal(m.casillas().length, 2);
  assert.equal(m.$('importml-si').disabled, true);
  assert.equal(m.$('importml-mas').hidden, false);
  assert.match(m.$('importml-estado').textContent, /Ver más/);
  const c = m.casillas()[1]; c.checked = true; c.onchange();
  assert.equal(m.$('importml-si').textContent, 'Importar 1');
  assert.equal(m.$('importml-todas').indeterminate, true);
  await m.d.verMas();
  assert.equal(m.llamadas[1].ruta, '/api/importables?desde=40');
  assert.deepEqual(m.casillas().map(x => x.checked), [false, true, false], 'la familia elegida sigue elegida y suma el talle nuevo');
  assert.equal(m.$('importml-mas').hidden, true);
  m.$('importml-todas').checked = true; m.d.elegirTodas();
  assert.equal(m.$('importml-si').textContent, 'Importar 3');
  await m.d.confirmar();
  assert.deepEqual(m.llamadas[2], { ruta: '/api/importar', cuerpo: { ids: ['a', 'b', 'c', 'd'] } });
  assert.equal(m.$('importml').abierto, false);
  assert.equal(m.refrescos(), 1);
  assert.match(m.toasts.at(-1), /importadas/);
});

await testA('importar (diálogo): nada para importar, error de ML con Reintentar, y fallos que quedan a la vista', async () => {
  const vacio = montarImportar([pagina([])]);
  await vacio.d.abrir();
  assert.match(vacio.$('importml-estado').textContent, /No hay nada para importar/);
  assert.equal(vacio.$('importml-todas-caja').hidden, true);
  assert.equal(vacio.$('importml-si').disabled, true);

  const m = montarImportar([new Error('MercadoLibre no responde'), pagina([pubF('a'), pubF('b')]), hecho(['a'], { fallaron: [{ id: 'b', error: 'no se pudo' }] }), new Error('sin red')]);
  await m.d.abrir();
  assert.equal(m.$('importml-aviso').hidden, false);
  assert.match(m.$('importml-aviso').hijos[0].textContent, /MercadoLibre no responde/);
  assert.equal(m.$('importml-mas').textContent, 'Reintentar');
  assert.doesNotMatch(m.$('importml-estado').textContent, /No hay nada/, 'un error no es "no hay nada"');
  await m.d.verMas();
  assert.equal(m.llamadas[1].ruta, '/api/importables?desde=0');
  assert.equal(m.$('importml-aviso').hidden, true);
  m.$('importml-todas').checked = true; m.d.elegirTodas();
  await m.d.confirmar();
  assert.equal(m.$('importml').abierto, true, 'con fallos no se cierra');
  assert.equal(m.casillas().length, 1, 'la importada sale de la lista');
  assert.equal(m.$('importml-aviso').hijos[1].hijos[0].textContent, 'T b: no se pudo');
  await m.d.confirmar();
  assert.match(m.$('importml-aviso').hijos[0].textContent, /No se pudo importar: sin red/);
  assert.equal(m.refrescos(), 2);
  assert.equal(m.$('importml-si').disabled, false, 'se puede reintentar');
});

await testA('importar (diálogo): mientras importa no se cierra ni se manda dos veces; una respuesta de una apertura vieja se ignora', async () => {
  let soltar;
  const m = montarImportar([pagina([pubF('a')]), () => new Promise(r => { soltar = r; })]);
  await m.d.abrir();
  m.$('importml-todas').checked = true; m.d.elegirTodas();
  const envio = m.d.confirmar();
  await tick();
  m.d.confirmar();
  m.d.cerrar();
  let frenado = false;
  m.d.alCancelar({ preventDefault: () => { frenado = true; } });
  assert.deepEqual([m.llamadas.length, m.$('importml').abierto, frenado, m.$('importml-si').disabled], [2, true, true, true]);
  soltar(hecho(['a']));
  await envio;
  assert.equal(m.$('importml').abierto, false);

  let vieja;
  const n = montarImportar([() => new Promise(r => { vieja = r; }), pagina([pubF('nueva')])]);
  const primera = n.d.abrir();
  n.d.cerrar();
  await n.d.abrir();
  vieja(pagina([pubF('vieja')]));
  await primera;
  assert.equal(n.casillas().length, 1);
  assert.equal(n.$('importml-lista').hijos[0].hijos[0].hijos[2].hijos[0].textContent, 'T nueva');
});

test('importar está cableado: index.html, app.js y sw.js (cada ?v= de la página es el mismo del shell offline)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const id of ['importml-abrir', 'importml', 'importml-cerrar', 'importml-todas-caja', 'importml-todas', 'importml-lista', 'importml-estado', 'importml-aviso', 'importml-mas', 'importml-si']) {
    assert.equal(html.split(`id="${id}"`).length, 2, `id ${id} una sola vez`);
  }
  assert.ok(html.indexOf('src="importar.js') > 0 && html.indexOf('src="importar.js') < html.indexOf('src="app.js'));
  const versionados = [...html.matchAll(/(?:src|href)="([\w-]+\.(?:js|css)\?v=\d+)"/g)].map(m => m[1]);
  assert.ok(versionados.length >= 6);
  for (const archivo of versionados) assert.ok(sw.includes(`'${archivo}'`), `${archivo} en el SHELL`);
  for (const [id, evento, fn] of [['importml-mas', 'click', 'verMas'], ['importml-todas', 'change', 'elegirTodas'], ['importml-si', 'click', 'confirmar'], ['importml-cerrar', 'click', 'cerrar'], ['importml', 'cancel', 'alCancelar']]) {
    assert.ok(fuenteApp.includes(`$('${id}').addEventListener('${evento}', importador.${fn});`), id);
  }
  assert.match(fuenteApp, /ImportarML\.copiarFotos\(reg\.fotos, conPrecio, bajarFoto\)/);
  assert.doesNotMatch(readFileSync(new URL('../importar.js', import.meta.url), 'utf8'), /\bdocument\b|\bfetch\(/);
});

/* ---------- ventas y mensajes de post-venta: el Worker real contra un MercadoLibre de mentira ---------- */

const VentasML = createRequire(import.meta.url)('../ventas.js');

const SECRETOS = ['Zulma', 'Quiroga', 'ZULMA.Q', '1155550000', '30111222', 'Calle Falsa', 'zulma@example.com', '777001'];
const orden = (n, extra = {}) => ({
  id: 2000000000000 + n, pack_id: null, date_created: `2026-11-${String(28 - (n % 27)).padStart(2, '0')}T10:00:00.000-03:00`, status: 'paid', total_amount: 1000 * n,
  seller: { id: 1 }, shipping: { id: 90 + n }, tags: ['paid', 'not_delivered'],
  buyer: { id: 777001, nickname: 'ZULMA.Q', first_name: 'Zulma', last_name: 'Quiroga', email: 'zulma@example.com', phone: { number: '1155550000' }, billing_info: { doc_number: '30111222' }, address: { street_name: 'Calle Falsa' } },
  order_items: [{ item: { id: `MLA${100000000 + n}`, title: `Producto vendido ${n}`, variation_attributes: [] }, quantity: 1, unit_price: 1000 * n }],
  payments: [{ status: 'approved' }], ...extra
});
const mensajeML = (n, de, texto, extra = {}) => ({ id: `m${n}`, from: { user_id: de }, to: { user_id: de === 1 ? 777001 : 1 }, text: texto,
  message_date: { created: `2026-11-20T10:${String(n % 60).padStart(2, '0')}:00.000Z` }, ...extra });

/**
 * El Worker real contra un MercadoLibre de mentira. `responder({ metodo, ruta, u, cuerpo })` puede devolver
 * { status, cuerpo } o { red: true } (se corta la conexión) para reemplazar lo de siempre.
 */
async function conVentas({ ordenes = [], charlas = {}, responder = () => null, sinToken = false } = {}, fn) {
  const { default: worker } = await import('./worker.js');
  const pedidos = [], enviados = [], registrado = [];
  const kv = fakeKV();
  const original = globalThis.fetch, logOriginal = console.log;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    const metodo = init.method || 'GET';
    const u = new URL(ruta, 'https://x');
    const cuerpo = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    pedidos.push(`${metodo} ${ruta}`);
    if (metodo === 'POST' && u.pathname.startsWith('/messages/')) enviados.push({ ruta, cuerpo });
    const dar = (status, c) => new Response(JSON.stringify(c), { status, headers: { 'content-type': 'application/json' } });
    const otro = responder({ metodo, ruta, u, cuerpo });
    if (otro?.red) throw new TypeError('fetch failed');
    if (otro) return dar(otro.status, otro.cuerpo);
    let m;
    if (u.pathname === '/orders/search') {
      const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'));
      return dar(200, { results: ordenes.slice(offset, offset + limit), paging: { total: ordenes.length, offset, limit } });
    }
    if ((m = /^\/orders\/(\d+)$/.exec(u.pathname))) { const o = ordenes.find(x => String(x.id) === m[1]); return o ? dar(200, o) : dar(404, { message: 'order not found' }); }
    if ((m = /^\/messages\/packs\/(\d+)\/sellers\/1$/.exec(u.pathname))) {
      if (metodo === 'POST') return dar(201, { id: 'nuevo' });
      const todos = charlas[m[1]] || [];
      const offset = Number(u.searchParams.get('offset')), limit = Number(u.searchParams.get('limit'));
      return dar(200, { paging: { total: todos.length, offset, limit }, conversation_status: { status: 'active' }, messages: todos.slice(offset, offset + limit) });
    }
    return dar(404, { message: `ruta no simulada: ${ruta}` });
  };
  console.log = (...a) => registrado.push(a.join(' '));
  try {
    if (!sinToken) await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 1, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo, metodo, clave = 'secreto') => {
      pedidos.length = 0;
      const r = await worker.fetch(new Request(`https://w.test${ruta}`, { method: metodo || (cuerpo ? 'POST' : 'GET'), body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        headers: { origin: 'http://localhost:5610', 'x-clave': clave, 'content-type': 'application/json' } }), env);
      return { status: r.status, cache: r.headers.get('cache-control'), ...(await r.json()), pedidos: [...pedidos] };
    };
    await fn({ llamar, kv, enviados, registrado });
  } finally {
    globalThis.fetch = original;
    console.log = logOriginal;
  }
}
const sinSecretos = (texto, donde) => { for (const s of SECRETOS) assert.ok(!texto.includes(s), `${donde} no puede tener «${s}»`); };
const todoElKV = kv => JSON.stringify([...kv.datos]);
const PA = { status: 403, cuerpo: { message: 'At least one policy returned UNAUTHORIZED.', code: 'PA_UNAUTHORIZED_RESULT_FROM_POLICIES', blocked_by: 'PolicyAgent', status: 403 } };

await testA('/api/ventas: más nuevas primero, paginado, un solo pedido a ML por página y cada venta con su registro y variante', async () => {
  const ordenes = Array.from({ length: 23 }, (_, i) => orden(i + 1));
  ordenes[0] = orden(1, { pack_id: 2000000099999, order_items: [
    { item: { id: 'MLA100000001', title: 'Remera', variation_attributes: [{ name: 'Color', value_name: 'Rojo' }, { name: 'Talle', value_name: 'M' }] }, quantity: 3, unit_price: 500 },
    { item: { id: 'MLA100000002', title: 'Zapatillas' }, quantity: 1, unit_price: 900 }] });
  await conVentas({ ordenes }, async ({ llamar, kv }) => {
    await guardarReg(llamar, 'registro-talles', { id: 'MLA100000002', items: [{ talle: '40', id: 'MLA100000002' }, { talle: '41', id: 'MLA100000003' }] });
    const r = await llamar('/api/ventas');
    assert.equal(r.status, 200, r.error);
    assert.deepEqual(r.pedidos, ['GET /orders/search?seller=1&sort=date_desc&offset=0&limit=20']);
    assert.equal(r.ventas.length, 20);
    assert.equal(r.siguiente, 20);
    assert.deepEqual(r.ventas[0], { id: '2000000000001', conversacion: '2000000099999', fecha: '2026-11-27T10:00:00.000-03:00', estado: 'paid', pago: 'approved', envio: 'sin_entregar', total: 1000,
      comprador: 'Zulma Quiroga', link: 'https://www.mercadolibre.com.ar/ventas/2000000099999/detalle', productos: [
        { mlId: 'MLA100000001', titulo: 'Remera', variante: 'Color: Rojo · Talle: M', cantidad: 3, precio: 500, registroId: null, comision: null },
        { mlId: 'MLA100000002', titulo: 'Zapatillas', variante: 'Talle: 40', cantidad: 1, precio: 900, registroId: 'registro-talles', comision: null, costo: 0, costoEnvio: 0, envioGratis: false }] });
    assert.equal(r.ventas[1].conversacion, '2000000000002', 'sin pack, la conversación es la venta');
    assert.equal(r.cache, 'no-store');
    const dos = await llamar('/api/ventas?desde=20');
    assert.deepEqual([dos.ventas.length, dos.siguiente], [3, null]);
    assert.ok(dos.pedidos.length === 1 && dos.pedidos[0].includes('offset=20'));
    for (const s of ['1155550000', '30111222', 'Calle Falsa', 'zulma@example.com', '777001']) assert.ok(!JSON.stringify(r.ventas).includes(s), `no se devuelve ${s}`);
    sinSecretos(todoElKV(kv), 'el KV');
  });
});

test('ventas (ficha): estado de pago y envío solo con lo que trae la búsqueda; nombre o apodo', () => {
  const f = extra => fichaVenta(orden(1, extra));
  assert.equal(f({ payments: [{ status: 'rejected' }, { status: 'approved' }] }).pago, 'approved');
  assert.equal(f({ payments: [{ status: 'approved' }, { status: 'refunded' }] }).pago, 'approved');
  assert.equal(f({ payments: [{ status: 'rejected' }, { status: 'pending' }] }).pago, 'pending');
  assert.equal(f({ payments: [] }).pago, null);
  assert.equal(f({ shipping: { id: 1, status: 'shipped' } }).envio, 'shipped');
  assert.equal(f({ tags: ['delivered'] }).envio, 'delivered');
  assert.equal(f({ tags: ['no_shipping'] }).envio, 'no_shipping');
  assert.equal(f({ tags: [] }).envio, null);
  assert.equal(f({ buyer: { nickname: 'APODO' } }).comprador, 'APODO');
  assert.equal(f({ buyer: undefined }).comprador, '');
  assert.equal(f({ total_amount: undefined }).total, null);
});

await testA('/api/ventas/<pack>/mensajes: nunca marca como leído, solo lee, en orden y sin ids de quien compró', async () => {
  const charla = [mensajeML(3, 777001, 'tercero', { message_attachments: [{}] }), mensajeML(1, 777001, 'primero'),
    mensajeML(2, 1, { plain: 'segundo' }, { message_moderation: { status: 'rejected' } })];
  await conVentas({ charlas: { 2000000099999: charla } }, async ({ llamar, kv, registrado }) => {
    const antes = todoElKV(kv);
    const r = await llamar('/api/ventas/2000000099999/mensajes');
    assert.equal(r.status, 200, r.error);
    assert.deepEqual(r.pedidos, ['GET /messages/packs/2000000099999/sellers/1?tag=post_sale&mark_as_read=false&limit=50&offset=0']);
    assert.deepEqual(r.mensajes.map(m => [m.texto, m.mio, m.adjuntos, m.moderado]), [['primero', false, 0, false], ['segundo', true, 0, true], ['tercero', false, 1, false]]);
    assert.deepEqual([r.bloqueo, r.incompleto, r.cache], [null, false, 'no-store']);
    assert.ok(!JSON.stringify(r.mensajes).includes('777001'));
    assert.equal(todoElKV(kv), antes, 'leer no escribe nada');
    assert.deepEqual(registrado, []);
  });
});

await testA('/api/ventas/<pack>/mensajes: junta las páginas, todas sin marcar leído, con tope; avisa la conversación bloqueada', async () => {
  const muchos = n => Array.from({ length: n }, (_, i) => mensajeML(i, 777001, `t${i}`));
  await conVentas({ charlas: { 5: muchos(120), 6: muchos(900) } }, async ({ llamar }) => {
    const r = await llamar('/api/ventas/5/mensajes');
    assert.deepEqual([r.mensajes.length, r.pedidos.length, r.incompleto], [120, 3, false]);
    const g = await llamar('/api/ventas/6/mensajes');
    assert.deepEqual([g.mensajes.length, g.pedidos.length, g.incompleto], [300, 6, true]);
    assert.ok([...r.pedidos, ...g.pedidos].every(p => p.startsWith('GET ') && p.includes('mark_as_read=false') && p.includes('tag=post_sale')));
  });
  await conVentas({ responder: () => ({ status: 200, cuerpo: { messages: [], conversation_status: { status: 'blocked', substatus: 'blocked_by_time' } } }) }, async ({ llamar }) => {
    assert.equal((await llamar('/api/ventas/5/mensajes')).bloqueo, 'blocked_by_time');
  });
});

await testA('ventas: errores claros (permiso, ML caído, respuesta rara, sin cuenta) sin detalle ni datos en el log', async () => {
  const casos = [
    ['/api/ventas', PA, 403, /leer las ventas.*Venta y envíos de un producto.*Volver a conectar/],
    ['/api/ventas/5/mensajes', PA, 403, /leer los mensajes.*Comunicaciones pre y post venta/],
    ['/api/ventas', { status: 500, cuerpo: { message: 'boom Zulma 777001' } }, 500, /boom/],
    ['/api/ventas/5/mensajes', { status: 403, cuerpo: { message: 'not your pack Zulma' } }, 403, /not your pack/],
    ['/api/ventas', { status: 200, cuerpo: { cualquiera: 1 } }, 502, /no es la lista de ventas/],
    ['/api/ventas/5/mensajes', { status: 200, cuerpo: {} }, 502, /no es la conversación/]
  ];
  for (const [ruta, respuesta, status, mensaje] of casos) {
    await conVentas({ responder: () => respuesta }, async ({ llamar, registrado }) => {
      const r = await llamar(ruta);
      assert.equal(r.status, status, ruta);
      assert.match(r.error, mensaje);
      assert.equal(r.detalle, null);
      assert.deepEqual(registrado, [`/api/ventas ${status}`]);
    });
  }
  await conVentas({ sinToken: true }, async ({ llamar }) => {
    for (const [ruta, cuerpo] of [['/api/ventas'], ['/api/ventas/5/mensajes'], ['/api/ventas/5/mensaje', { texto: 'hola' }]]) {
      const r = await llamar(ruta, cuerpo);
      assert.deepEqual([r.status, r.pedidos], [409, []], ruta);
    }
  });
});

await testA('enviar mensaje: valida vacío y largo antes de pedirle nada a MercadoLibre; sin clave no hay envío', async () => {
  await conVentas({ ordenes: [orden(1)] }, async ({ llamar, enviados }) => {
    const ruta = '/api/ventas/2000000000001/mensaje';
    for (const [texto, mensaje] of [['', /Escribí/], ['  \n ', /Escribí/], [undefined, /Escribí/], [5, /Escribí/], ['a'.repeat(351), /351 caracteres.*350/]]) {
      const r = await llamar(ruta, { texto });
      assert.deepEqual([r.status, r.pedidos], [400, []], String(texto).slice(0, 10));
      assert.match(r.error, mensaje);
    }
    assert.equal((await llamar(ruta, { texto: 'hola' }, 'POST', 'otra')).status, 401);
    assert.equal((await llamar(ruta)).status, 405, 'con GET no se envía');
    assert.equal((await llamar('/api/ventas/abc/mensaje', { texto: 'hola' })).status, 404);
    assert.equal(enviados.length, 0);
    assert.equal((await llamar(ruta, { texto: 'a'.repeat(350) })).status, 200);
    assert.equal(enviados.length, 1);
  });
});

await testA('enviar mensaje: un solo POST, a quien dice MercadoLibre (no la app), en el pack de la venta y sin guardar nada', async () => {
  await conVentas({ ordenes: [orden(1, { pack_id: 2000000099999 }), orden(2)] }, async ({ llamar, kv, enviados, registrado }) => {
    const antes = todoElKV(kv);
    const r = await llamar('/api/ventas/2000000000001/mensaje', { texto: '  Hola.\r\nTe espero.  ', to: { user_id: '5' }, comprador: '5' });
    assert.deepEqual([r.status, r.ok], [200, true]);
    assert.deepEqual(r.pedidos, ['GET /orders/2000000000001', 'POST /messages/packs/2000000099999/sellers/1?tag=post_sale']);
    assert.deepEqual(enviados[0].cuerpo, { from: { user_id: '1' }, to: { user_id: '777001' }, text: 'Hola.\nTe espero.' });
    await llamar('/api/ventas/2000000000002/mensaje', { texto: 'chau' });
    assert.ok(enviados[1].ruta.startsWith('/messages/packs/2000000000002/'));
    assert.equal(todoElKV(kv), antes, 'enviar no escribe en el KV');
    assert.deepEqual(registrado, []);
  });
});

await testA('enviar mensaje: nunca reintenta; si no se sabe si salió lo dice; permiso explicado; nada en el log', async () => {
  const casos = [
    [{ status: 500, cuerpo: { message: 'Zulma 777001' } }, 502, /No sé si el mensaje llegó/],
    [{ status: 504, cuerpo: {} }, 502, /No sé si el mensaje llegó/],
    [{ red: true }, 502, /No sé si el mensaje llegó/],
    [{ status: 408, cuerpo: {} }, 502, /No sé si el mensaje llegó/],
    [PA, 403, /enviar mensajes.*Comunicaciones pre y post venta.*Lectura y escritura/],
    [{ status: 403, cuerpo: { message: 'conversation blocked' } }, 403, /no aceptó el mensaje: conversation blocked/],
    [{ status: 429, cuerpo: { message: 'too many requests' } }, 429, /no aceptó/],
    [{ status: 401, cuerpo: {} }, 409, /Volvé a conectar/]
  ];
  for (const [respuesta, status, mensaje] of casos) {
    await conVentas({ ordenes: [orden(1)], responder: p => (p.metodo === 'POST' ? respuesta : null) }, async ({ llamar, kv, enviados, registrado }) => {
      const antes = todoElKV(kv);
      const r = await llamar('/api/ventas/2000000000001/mensaje', { texto: 'secreto del mensaje' });
      assert.equal(r.status, status, JSON.stringify(respuesta));
      assert.match(r.error, mensaje);
      assert.equal(enviados.length, 1, 'un intento y nada más');
      assert.equal(r.detalle, null);
      assert.equal(todoElKV(kv), antes);
      assert.deepEqual(registrado, [`/api/ventas ${status}`]);
    });
  }
});

await testA('enviar mensaje: si falla antes (no se lee la venta, es de otra cuenta o no dice quién compró) no sale nada', async () => {
  const leer = r => p => (p.u.pathname.startsWith('/orders/') ? r : null);
  const casos = [
    [leer({ status: 500, cuerpo: {} }), 424, /no salió/],
    [leer({ red: true }), 424, /no salió/],
    [leer(PA), 403, /Venta y envíos/],
    [leer({ status: 404, cuerpo: { message: 'order not found' } }), 404, /order not found/],
    [leer({ status: 200, cuerpo: orden(1, { seller: { id: 2 } }) }), 403, /no es de tu cuenta/],
    [leer({ status: 200, cuerpo: orden(1, { buyer: {} }) }), 422, /a quién escribirle/]
  ];
  for (const [responder, status, mensaje] of casos) {
    await conVentas({ responder }, async ({ llamar, enviados }) => {
      const r = await llamar('/api/ventas/2000000000001/mensaje', { texto: 'hola' });
      assert.equal(r.status, status, String(mensaje));
      assert.match(r.error, mensaje);
      assert.equal(enviados.length, 0);
    });
  }
});

/* ---------- ventas: el código REAL de ventas.js ---------- */

/** El diálogo real con un DOM mínimo. `contestar(ruta, cuerpo)` hace de API (puede devolver una promesa o un Error). */
function montarVentas(contestar) {
  const els = new Map();
  const crear = tag => ({ tag, hijos: [], textContent: '', className: '', hidden: false, disabled: false, replaceChildren(...h) { this.hijos = h; }, append(...h) { this.hijos.push(...h); } });
  const $ = id => { if (!els.has(id)) els.set(id, Object.assign(crear('x'), { value: '', abierto: false, showModal() { this.abierto = true; }, close() { this.abierto = false; } })); return els.get(id); };
  const llamadas = [], vistos = [];
  const d = VentasML.crearVentas({ $, crear, pesos: n => `$${n}`, alVerRegistro: id => vistos.push(id),
    api: async (ruta, cuerpo) => { llamadas.push({ ruta, cuerpo }); const v = await contestar(ruta, cuerpo); if (v instanceof Error) throw v; return v; } });
  const posts = () => llamadas.filter(l => l.cuerpo !== undefined);
  const escribir = t => { $('ventas-texto').value = t; d.escribir(); };
  const botones = () => $('ventas-lista').hijos.map(li => li.hijos[0]);
  const aviso = id => $(id).hijos[0]?.textContent || '';
  return { d, $, llamadas, posts, escribir, botones, aviso, vistos };
}
const ventaF = (id, extra = {}) => ({ id, conversacion: `p${id}`, fecha: '2026-11-20T10:00:00.000Z', estado: 'paid', pago: 'approved', envio: null, total: 100, comprador: `Comprador ${id}`,
  link: `https://www.mercadolibre.com.ar/ventas/${id}/detalle`, productos: [{ titulo: `Cosa ${id}`, variante: '', cantidad: 1, precio: 100, registroId: null }], ...extra });
const charlaF = (mensajes = [], extra = {}) => ({ mensajes, bloqueo: null, incompleto: false, ...extra });
const apiVentas = ({ lista = [ventaF('1'), ventaF('2')], charla = () => charlaF(), envio = () => ({ ok: true }) } = {}) => (ruta, cuerpo) => {
  if (ruta.startsWith('/api/ventas?')) return { ventas: lista, siguiente: null };
  return ruta.endsWith('/mensajes') ? charla(ruta) : envio(ruta, cuerpo);
};
const abierta = async opciones => { const m = montarVentas(apiVentas(opciones)); await m.d.abrir(); await m.botones()[0].onclick(); return m; };
const errorHTTP = (mensaje, status) => Object.assign(new Error(mensaje), { status });

await testA('ventas (diálogo): lista, "Ver más" sin repetir, abrir una venta lee sus mensajes y enlaza a ML y a la app', async () => {
  const conRegistro = ventaF('2', { productos: [{ titulo: 'Zapas', variante: 'Talle: 40', cantidad: 2, precio: 50, registroId: 'reg-2' }, { titulo: 'Otra', variante: '', cantidad: 1, precio: 1, registroId: null }] });
  const m = montarVentas((ruta) => (ruta === '/api/ventas?desde=0' ? { ventas: [ventaF('1'), conRegistro], siguiente: 20 }
    : ruta === '/api/ventas?desde=20' ? { ventas: [conRegistro, ventaF('3')], siguiente: null }
      : charlaF([{ id: 'a', mio: false, texto: '<b>hola</b>', fecha: null, adjuntos: 1, moderado: false }, { id: 'b', mio: true, texto: 'chau', fecha: null, adjuntos: 0, moderado: false }])));
  await m.d.abrir();
  assert.equal(m.$('ventas').abierto, true);
  assert.equal(m.botones().length, 2);
  assert.equal(m.$('ventas-mas').hidden, false);
  assert.match(m.botones()[1].hijos[0].textContent, /Zapas · Talle: 40 · 2 u\. \(y 1 más\)/);
  assert.match(m.botones()[0].hijos[1].textContent, /\$100 · Pago acreditado/);
  assert.equal(m.botones()[0].hijos[2].textContent, 'Compró: Comprador 1');
  await m.d.verMas();
  assert.equal(m.botones().length, 3, 'la repetida no se suma');
  assert.equal(m.$('ventas-mas').hidden, true);
  await m.botones()[1].onclick();
  assert.equal(m.llamadas.at(-1).ruta, '/api/ventas/p2/mensajes');
  assert.deepEqual([m.$('ventas-lista-caja').hidden, m.$('ventas-detalle').hidden, m.$('ventas-ver').href, m.$('ventas-registro').hidden],
    [true, false, 'https://www.mercadolibre.com.ar/ventas/2/detalle', false]);
  const [uno, dos] = m.$('ventas-mensajes').hijos;
  assert.deepEqual([uno.className, uno.hijos[1].textContent, uno.hijos[2].textContent], ['', '<b>hola</b>', 'Tiene un archivo adjunto: miralo en MercadoLibre.']);
  assert.equal(dos.className, 'mio');
  m.d.verRegistro();
  assert.deepEqual([m.vistos, m.$('ventas').abierto], [['reg-2'], false]);
  assert.equal(m.posts().length, 0);
});

await testA('ventas (diálogo): sin ventas, y errores de ML con Reintentar (lista y mensajes)', async () => {
  const vacio = montarVentas(apiVentas({ lista: [] }));
  await vacio.d.abrir();
  assert.match(vacio.$('ventas-estado').textContent, /Todavía no hay ventas/);
  assert.equal(vacio.$('ventas-aviso').hidden, true);

  let veces = 0, lecturas = 0;
  const m = montarVentas(ruta => {
    if (ruta.startsWith('/api/ventas?')) return veces++ ? { ventas: [ventaF('1')], siguiente: null } : errorHTTP('se cayó ML', 500);
    return lecturas++ ? charlaF() : errorHTTP('sin permiso', 403);
  });
  await m.d.abrir();
  assert.match(m.aviso('ventas-aviso'), /No se pudieron traer las ventas: se cayó ML/);
  assert.equal(m.$('ventas-estado').textContent, '', 'no dice que no hay ventas');
  assert.equal(m.$('ventas-mas').textContent, 'Reintentar');
  await m.d.verMas();
  assert.equal(m.llamadas.at(-1).ruta, '/api/ventas?desde=0');
  assert.deepEqual([m.botones().length, m.$('ventas-aviso').hidden], [1, true]);
  await m.botones()[0].onclick();
  assert.match(m.aviso('ventas-mensajes-aviso'), /No se pudieron leer los mensajes: sin permiso/);
  assert.equal(m.$('ventas-mensajes-actualizar').textContent, 'Reintentar');
  m.escribir('hola');
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual([m.$('ventas-revisar').disabled, m.$('ventas-confirmar').hidden, m.posts().length], [true, true, 0], 'sin ver la conversación no se escribe');
  await m.d.actualizarMensajes();
  assert.deepEqual([m.$('ventas-mensajes-aviso').hidden, m.$('ventas-revisar').disabled], [true, false]);
  assert.match(m.$('ventas-mensajes-estado').textContent, /Todavía no hay mensajes/);
});

await testA('ventas (diálogo): no se envía sin confirmar; se muestra el texto exacto y se manda ese', async () => {
  const m = await abierta();
  m.escribir('  Hola, mañana lo tenés.  ');
  assert.equal(m.$('ventas-contador').textContent, '22 / 350');
  await m.d.enviar();
  assert.equal(m.posts().length, 0, 'sin revisar no hay envío');
  m.d.revisar();
  assert.deepEqual([m.posts().length, m.$('ventas-confirmar').hidden, m.$('ventas-responder').hidden], [0, false, true]);
  assert.equal(m.$('ventas-confirmar-texto').textContent, 'Hola, mañana lo tenés.');
  assert.match(m.$('ventas-confirmar-para').textContent, /Comprador 1/);
  m.d.editar();
  await m.d.enviar();
  assert.deepEqual([m.posts().length, m.$('ventas-confirmar').hidden, m.$('ventas-texto').value], [0, true, '  Hola, mañana lo tenés.  ']);
  m.d.revisar();
  let frenado = false;
  m.d.alCancelar({ preventDefault: () => { frenado = true; } });   // Esc con la confirmación a la vista
  await m.d.enviar();
  assert.deepEqual([frenado, m.posts().length], [true, 0]);
  m.d.revisar();
  m.$('ventas-texto').value = 'otra cosa';
  await m.d.enviar();
  assert.deepEqual(m.posts(), [{ ruta: '/api/ventas/1/mensaje', cuerpo: { texto: 'Hola, mañana lo tenés.' } }]);
  assert.equal(m.aviso('ventas-envio-aviso'), 'Mensaje enviado.');
  assert.equal(m.$('ventas-texto').value, '');
  assert.equal(m.llamadas.at(-1).ruta, '/api/ventas/p1/mensajes', 'relee la conversación');
});

await testA('ventas (diálogo): vacío, demasiado largo o conversación cerrada no llegan a la confirmación', async () => {
  const m = await abierta();
  for (const t of ['', '   ', 'a'.repeat(351)]) {
    m.escribir(t);
    assert.equal(m.$('ventas-revisar').disabled, true);
    m.d.revisar();
    await m.d.enviar();
    assert.equal(m.$('ventas-confirmar').hidden, true);
  }
  assert.equal(m.$('ventas-contador').className, 'ayuda pasado');
  m.escribir('a'.repeat(350));
  assert.equal(m.$('ventas-revisar').disabled, false);
  const c = await abierta({ charla: () => charlaF([], { bloqueo: 'blocked_by_time' }) });
  c.escribir('hola');
  c.d.revisar();
  await c.d.enviar();
  assert.deepEqual([c.$('ventas-responder').hidden, c.$('ventas-confirmar').hidden, c.posts().length, m.posts().length], [true, true, 0, 0]);
  assert.match(c.$('ventas-mensajes-estado').textContent, /pasó el plazo/);
});

await testA('ventas (diálogo): sin doble envío, y mientras envía no se cierra ni se cambia de venta', async () => {
  let soltar;
  const m = await abierta({ envio: () => new Promise(r => { soltar = r; }) });
  m.escribir('hola');
  m.d.revisar();
  const envio = m.d.enviar();
  await tick();
  m.d.enviar();
  m.d.revisar();
  m.d.enviar();
  m.d.volver();
  m.d.cerrar();
  m.botones()[1]?.onclick();
  let frenado = false;
  m.d.alCancelar({ preventDefault: () => { frenado = true; } });
  m.d.abrir();
  assert.deepEqual([m.posts().length, m.$('ventas').abierto, m.$('ventas-detalle').hidden, frenado, m.$('ventas-revisar').disabled, m.$('ventas-texto').disabled], [1, true, false, true, true, true]);
  assert.equal(m.llamadas.length, 3, 'ni siquiera se pidió otra cosa');
  soltar({ ok: true });
  await envio;
  await m.d.enviar();
  assert.equal(m.posts().length, 1);
  assert.equal(m.$('ventas-texto').disabled, false);
});

await testA('ventas (diálogo): la confirmación es de UNA venta; cambiar o cerrar la anula y el borrador queda en la suya', async () => {
  const m = await abierta();
  m.escribir('para la uno');
  m.d.revisar();
  m.d.volver();
  await m.d.enviar();
  await m.botones()[1].onclick();
  await m.d.enviar();
  assert.equal(m.$('ventas-texto').value, '');
  m.d.volver();
  await m.botones()[0].onclick();
  assert.equal(m.$('ventas-texto').value, 'para la uno');
  assert.equal(m.$('ventas-confirmar').hidden, true);
  m.d.revisar();
  m.d.cerrar();
  await m.d.enviar();
  await m.d.abrir();
  await m.d.enviar();
  assert.equal(m.posts().length, 0);
});

await testA('ventas (diálogo): envío dudoso avisa y relee sin reenviar; un rechazo claro muestra el motivo', async () => {
  for (const falla of [new TypeError('Failed to fetch'), errorHTTP('Error 502', 502)]) {
    const m = await abierta({ envio: () => falla });
    m.escribir('hola');
    m.d.revisar();
    await m.d.enviar();
    await m.d.enviar();
    assert.equal(m.posts().length, 1);
    assert.match(m.aviso('ventas-envio-aviso'), /No sé si el mensaje llegó/);
    assert.equal(m.$('ventas-texto').value, 'hola', 'el texto no se pierde');
    assert.equal(m.llamadas.at(-1).ruta, '/api/ventas/p1/mensajes');
  }
  const m = await abierta({ envio: () => errorHTTP('Falta el permiso tal', 403) });
  m.escribir('hola');
  m.d.revisar();
  await m.d.enviar();
  assert.equal(m.aviso('ventas-envio-aviso'), 'Falta el permiso tal');
  assert.deepEqual([m.posts().length, m.llamadas.length, m.$('ventas-texto').value], [1, 3, 'hola']);
});

await testA('ventas (diálogo): una respuesta atrasada no pisa la venta abierta ni una apertura nueva', async () => {
  let soltar;
  const m = montarVentas(apiVentas({ charla: ruta => (ruta.includes('p1') ? new Promise(r => { soltar = r; }) : charlaF([{ id: 'b', mio: false, texto: 'de la dos', adjuntos: 0 }])) }));
  await m.d.abrir();
  const vieja = m.botones()[0].onclick();
  await tick();
  m.d.volver();
  await m.botones()[1].onclick();
  soltar(charlaF([{ id: 'a', mio: false, texto: 'de la uno', adjuntos: 0 }]));
  await vieja;
  assert.deepEqual(m.$('ventas-mensajes').hijos.map(li => li.hijos[1].textContent), ['de la dos']);
  let lista;
  let veces = 0;
  const n = montarVentas(() => (veces++ ? { ventas: [ventaF('nueva')], siguiente: null } : new Promise(r => { lista = r; })));
  const primera = n.d.abrir();
  n.d.cerrar();
  await n.d.abrir();
  lista({ ventas: [ventaF('vieja')], siguiente: null });
  await primera;
  assert.equal(n.botones().length, 1);
  assert.match(n.botones()[0].hijos[0].textContent, /nueva/);
});

await testA('ventas (demo): listas, mensajes y envío con datos inventados; las fallas simuladas', async () => {
  const demo = VentasML.crearDemo({ registros: () => ['reg-demo'] });
  const una = await demo('/api/ventas?desde=0');
  assert.equal(una.ventas[0].productos[0].registroId, 'reg-demo');
  const dos = await demo(`/api/ventas?desde=${una.siguiente}`);
  assert.deepEqual([una.ventas.length, dos.ventas.length, dos.siguiente], [3, 1, null]);
  const ruta = `/api/ventas/${una.ventas[1].conversacion}/mensaje`;
  assert.equal((await demo(`${ruta}s`)).mensajes.length, 0);
  await demo(ruta, { texto: 'hola' });
  assert.deepEqual((await demo(`${ruta}s`)).mensajes.map(m => [m.texto, m.mio]), [['hola', true]]);
  assert.ok((await demo(`/api/ventas/${dos.ventas[0].conversacion}/mensajes`)).bloqueo);
  await assert.rejects(demo(ruta, { texto: ' ' }), /Escribí/);
  for (const [falla, args] of [['ventas', ['/api/ventas?desde=0']], ['mensajes', [`${ruta}s`]], ['enviar', [ruta, { texto: 'a' }]]]) {
    await assert.rejects(VentasML.crearDemo({ fallas: new Set([falla]) })(...args), /Falla simulada/);
  }
});

test('ventas: el Worker y la app aceptan el mismo largo; los datos de compradores no se guardan ni se interpretan como HTML', () => {
  assert.equal(VentasML.MAX_MENSAJE, MAX_MENSAJE);
  assert.equal(MAX_MENSAJE, 350);
  const front = readFileSync(new URL('../ventas.js', import.meta.url), 'utf8');
  assert.doesNotMatch(front, /localStorage\b[.(\[]|sessionStorage|indexedDB|innerHTML|\bdocument\b|\bfetch\(|\bcaches\./);
  const bloque = readFileSync(new URL('./worker.js', import.meta.url), 'utf8').split('/* ---------- ventas y mensajes de post-venta')[1].split('/* ---------- entrada')[0];
  assert.doesNotMatch(bloque, /KV\.(put|delete)/);
  assert.equal(bloque.match(/metodo: 'POST'/g).length, 1, 'un solo envío en todo el bloque');
});

test('ventas está cableado: index.html, app.js y sw.js', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const fuente = readFileSync(new URL('../ventas.js', import.meta.url), 'utf8');
  const usados = [...new Set([...fuente.matchAll(/(?:\$|avisar)\('(ventas[\w-]*)'/g)].map(m => m[1]))];
  assert.ok(usados.length >= 20);
  for (const id of [...usados, 'ventas-abrir']) assert.equal(html.split(`id="${id}"`).length, 2, `id ${id} una sola vez`);
  assert.ok(html.indexOf('src="ventas.js') > 0 && html.indexOf('src="ventas.js') < html.indexOf('src="app.js'));
  assert.match(sw, /'ventas\.js\?v=\d+'/);
  for (const [id, evento, fn] of [['ventas-mas', 'click', 'verMas'], ['ventas-volver', 'click', 'volver'], ['ventas-registro', 'click', 'verRegistro'], ['ventas-mensajes-actualizar', 'click', 'actualizarMensajes'],
    ['ventas-texto', 'input', 'escribir'], ['ventas-revisar', 'click', 'revisar'], ['ventas-editar', 'click', 'editar'], ['ventas-enviar', 'click', 'enviar'], ['ventas-cerrar', 'click', 'cerrar'], ['ventas', 'cancel', 'alCancelar']]) {
    assert.ok(fuenteApp.includes(`$('${id}').addEventListener('${evento}', ventasML.${fn});`), id);
  }
  assert.match(fuenteApp, /if \(ruta\.startsWith\('\/api\/ventas'\)\) return demoVentas\(ruta, cuerpo\);/);
  assert.equal(fuenteApp.match(/ventasML\.enviar/g).length, 1);
});

/* ---------- aviso de preguntas nuevas: Web Push, cron y pantalla ---------- */

const nodeCrypto = await import('node:crypto');
const vm = await import('node:vm');
const WP = await import('./webpush.js');
const AV = await import('./avisos.js');
const AvisosVY = createRequire(import.meta.url)('../avisos.js');

const b64 = x => Buffer.from(x).toString('base64url');
const deB64 = t => Buffer.from(t, 'base64url');

/** Un navegador suscripto, con SU clave privada para poder abrir lo que le mandan. */
function suscriptor(n = 1, host = 'fcm.googleapis.com') {
  const ecdh = nodeCrypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = nodeCrypto.randomBytes(16);
  const endpoint = `https://${host}/fcm/send/disp-${n}`;
  return { ecdh, auth, endpoint, cuerpo: { endpoint, expirationTime: null, keys: { p256dh: b64(ecdh.getPublicKey()), auth: b64(auth) } } };
}

/** El lado del navegador del RFC 8291, escrito aparte con node:crypto (no comparte código con webpush.js). */
function descifrar(cuerpo, s) {
  const b = Buffer.from(cuerpo);
  const sal = b.subarray(0, 16), largo = b[20], clave = b.subarray(21, 21 + largo), resto = b.subarray(21 + largo);
  assert.equal(b.readUInt32BE(16), 4096);
  const hk = (material, salt, info, n) => Buffer.from(nodeCrypto.hkdfSync('sha256', material, salt, info, n));
  const ikm = hk(s.ecdh.computeSecret(clave), s.auth, Buffer.concat([Buffer.from('WebPush: info\0'), s.ecdh.getPublicKey(), clave]), 32);
  const d = nodeCrypto.createDecipheriv('aes-128-gcm', hk(ikm, sal, 'Content-Encoding: aes128gcm\0', 16), hk(ikm, sal, 'Content-Encoding: nonce\0', 12));
  d.setAuthTag(resto.subarray(-16));
  const claro = Buffer.concat([d.update(resto.subarray(0, -16)), d.final()]);
  assert.equal(claro.at(-1), 2, 'cierre del último registro');
  return claro.subarray(0, -1).toString('utf8');
}

await testA('Web Push: cifra byte por byte como el vector del RFC 8291 (apéndice A)', async () => {
  const efimeraPublica = deB64('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const privada = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
    x: b64(efimeraPublica.subarray(1, 33)), y: b64(efimeraPublica.subarray(33)) }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const r = await WP.cifrar({ p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    'When I grow up, I want to be a watermelon', { sal: new Uint8Array(deB64('DGv6ra1nlYgDCS1FRnbzlw')), privada, publica: new Uint8Array(efimeraPublica) });
  assert.equal(b64(r), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

await testA('Web Push: el suscriptor abre el mensaje con su clave; sal y clave efímera nuevas cada vez; tope de largo', async () => {
  const s = suscriptor();
  const mensaje = 'Pregunta nueva: ¿Está disponible? 😀 año';
  const [a, b] = [await WP.cifrar(s.cuerpo.keys, mensaje), await WP.cifrar(s.cuerpo.keys, mensaje)];
  assert.equal(descifrar(a, s), mensaje);
  assert.equal(descifrar(b, s), mensaje);
  assert.notDeepEqual(a.subarray(0, 16), b.subarray(0, 16));
  assert.notDeepEqual(a.subarray(21, 86), b.subarray(21, 86));
  assert.throws(() => descifrar(a, suscriptor()), 'otro suscriptor no lo puede abrir');
  assert.equal((await WP.cifrar(s.cuerpo.keys, 'a'.repeat(3993))).length, 4096);
  await assert.rejects(WP.cifrar(s.cuerpo.keys, 'a'.repeat(3994)), /demasiado largo/);
});

await testA('VAPID: JWT ES256 firmado con el par propio, para el origen del servicio y que vence antes de 24 h', async () => {
  const vapid = await WP.generarVapid();
  const ahora = Date.now();
  const cab = await WP.cabeceraVapid('https://web.push.apple.com/abc/def?x=1', vapid, ahora);
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(cab);
  assert.ok(m, cab);
  assert.equal(m[4], vapid.publica);
  assert.deepEqual(JSON.parse(deB64(m[1])), { typ: 'JWT', alg: 'ES256' });
  const c = JSON.parse(deB64(m[2]));
  assert.equal(c.aud, 'https://web.push.apple.com');
  assert.ok(c.exp > ahora / 1000 && c.exp - ahora / 1000 <= 24 * 3600);
  assert.match(c.sub, /^(https:|mailto:)/);
  const punto = deB64(vapid.publica);
  const clave = nodeCrypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(punto.subarray(1, 33)), y: b64(punto.subarray(33)) } });
  assert.ok(nodeCrypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: clave, dsaEncoding: 'ieee-p1363' }, deB64(m[3])));
});

test('avisos: solo direcciones https de servicios de push conocidos', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc:def', 'https://android.googleapis.com/gcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/QabC', 'https://wns2-by3p.notify.windows.com/w/?token=abc', 'https://fcm.googleapis.com:443/fcm/send/x']) assert.equal(WP.endpointValido(ok), true, ok);
  for (const mal of ['http://fcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://evilpush.apple.com/x',
    'https://push.apple.com/x', 'https://.push.apple.com/x', 'https://googleapis.com/x', 'https://storage.googleapis.com/x', 'https://notify.windows.com.evil.com/x',
    'https://u:c@fcm.googleapis.com/x', 'https://fcm.googleapis.com@evil.com/x', 'https://evil.com\\@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://127.0.0.1/x', 'https://localhost/x',
    'https://169.254.169.254/latest', 'https://api.mercadolibre.com/answers', 'ftp://fcm.googleapis.com/x', '//fcm.googleapis.com/x', 'no es una url', '', null, 5,
    `https://fcm.googleapis.com/${'a'.repeat(1000)}`]) assert.equal(WP.endpointValido(mal), false, String(mal).slice(0, 60));
});

const HORA = 3600e3;

/**
 * El Worker real (rutas y cron) contra un MercadoLibre y un servicio de push de mentira. `push(url)` devuelve el
 * estado que contesta el servicio; `ml(ruta)` puede devolver { status, cuerpo } para reemplazar lo de siempre.
 */
async function conAvisos({ preguntas = [], push = () => 201, ml = () => null, vence = Date.now() + 5 * HORA, sinToken = false } = {}, fn) {
  const { default: worker } = await import('./worker.js');
  const kv = fakeKV();
  const borradas = [];
  const borrarKV = kv.delete.bind(kv);
  kv.delete = async k => { borradas.push(k); return borrarKV(k); };
  const mundo = { preguntas, push, ml, pedidos: [], enviados: [], registrado: [], refrescos: 0 };
  const original = globalThis.fetch, logOriginal = console.log;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const dar = (status, c) => new Response(JSON.stringify(c), { status, headers: { 'content-type': 'application/json' } });
    if (u.hostname !== 'api.mercadolibre.com') {
      mundo.pedidos.push(`PUSH ${u.href}`);
      mundo.enviados.push({ url: u.href, init });
      const status = await mundo.push(u.href);
      if (status === 'red') throw new TypeError('fetch failed');
      return new Response(null, { status });
    }
    const ruta = u.pathname + u.search;
    mundo.pedidos.push(`${init.method || 'GET'} ${ruta}`);
    const otro = mundo.ml(ruta);
    if (otro) return dar(otro.status, otro.cuerpo);
    if (u.pathname === '/oauth/token') {
      mundo.refrescos++;
      await new Promise(r => setTimeout(r, 5));
      return dar(200, { access_token: `nuevo${mundo.refrescos}`, refresh_token: `r${mundo.refrescos + 1}`, user_id: 1, expires_in: 21600 });
    }
    if (u.pathname === '/my/received_questions/search') return dar(200, { questions: mundo.preguntas });
    if (u.pathname === '/users/me') return dar(200, { id: 1, nickname: 'prueba', tags: [] });
    if (u.pathname === '/items') return dar(200, u.searchParams.get('ids').split(',').map(id => ({ code: 200, body: { id, title: `Título en ML de ${id}` } })));
    return dar(404, { message: `ruta no simulada: ${ruta}` });
  };
  console.log = (...a) => mundo.registrado.push(a.join(' '));
  try {
    if (!sinToken) await kv.put('ml:tokens', JSON.stringify({ access_token: 'viejo', refresh_token: 'r1', user_id: 1, vence }));
    kv.escrituras.length = 0;
    const env = { KV: kv, APP_SECRET: 'secreto', ML_CLIENT_ID: 'id', ML_CLIENT_SECRET: 'sec' };
    const llamar = async (ruta, cuerpo, metodo, clave = 'secreto') => {
      const r = await worker.fetch(new Request(`https://w.test${ruta}`, { method: metodo || (cuerpo ? 'POST' : 'GET'), body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        headers: { origin: 'http://localhost:5610', 'x-clave': clave, 'content-type': 'application/json' } }), env);
      const texto = await r.text();
      return { status: r.status, texto, ...JSON.parse(texto) };
    };
    const anotar = async (...subs) => {
      await llamar('/api/avisos/clave');
      for (const s of subs) assert.equal((await llamar('/api/avisos/suscribir', s.cuerpo)).status, 200);
    };
    const vuelta = async () => {
      mundo.pedidos.length = 0; mundo.enviados.length = 0; kv.escrituras.length = 0; borradas.length = 0;
      await worker.scheduled({ cron: '*/10 * * * *' }, env);
      return { pedidos: [...mundo.pedidos], enviados: [...mundo.enviados], escrituras: kv.escrituras.map(e => e.k), borradas: [...borradas] };
    };
    await fn({ mundo, kv, env, llamar, anotar, vuelta, worker });
  } finally {
    globalThis.fetch = original;
    console.log = logOriginal;
  }
}
const preguntaML = (n, extra = {}) => ({ id: 9000 + n, item_id: `MLA${100000000 + n}`, text: `Hola, pregunta número ${n}`, status: 'UNANSWERED',
  date_created: `2026-11-${String(10 + n).padStart(2, '0')}T10:00:00.000-03:00`, from: { id: 55512345, nickname: 'PREGUNTON', answered_questions: 7 }, ...extra });

await testA('avisos (rutas): piden la clave; la pública se genera una sola vez y la privada no sale por ninguna ruta ni log', async () => {
  const s = suscriptor();
  await conAvisos({ preguntas: [preguntaML(1)], push: () => 500 }, async ({ llamar, kv, mundo, vuelta }) => {
    for (const [ruta, cuerpo] of [['/api/avisos/clave'], ['/api/avisos/suscribir', s.cuerpo], ['/api/avisos/desuscribir', { endpoint: s.endpoint }], ['/api/avisos/prueba', { endpoint: s.endpoint }]]) {
      assert.equal((await llamar(ruta, cuerpo, undefined, 'otra')).status, 401, ruta);
    }
    assert.equal(kv.escrituras.length, 0);
    const [a, b] = await Promise.all([llamar('/api/avisos/clave'), llamar('/api/avisos/clave')]);
    const c = await llamar('/api/avisos/clave');
    assert.deepEqual([a.clave, b.clave], [c.clave, c.clave]);
    assert.equal(kv.escrituras.filter(e => e.k === 'push:vapid').length, 1);
    assert.equal(deB64(c.clave).length, 65);
    const privada = JSON.parse(kv.datos.get('push:vapid')).privada.d;
    assert.ok(privada.length > 40);
    const respuestas = [a, b, c, await llamar('/api/avisos/suscribir', s.cuerpo), await llamar('/api/avisos/prueba', { endpoint: s.endpoint }),
      await llamar('/api/registros/push:vapid'), await llamar('/api/registros'), await llamar('/api/estado'), await llamar('/api/preguntas')];
    await vuelta();
    respuestas.push(await llamar('/api/avisos/desuscribir', { endpoint: s.endpoint }));
    assert.equal(respuestas[5].status, 400, 'el KV no se lee por /api/registros');
    assert.deepEqual(Object.keys(JSON.parse(c.texto)), ['clave']);
    assert.ok(!respuestas.some(r => r.texto.includes(privada)), 'respuestas');
    assert.ok(mundo.registrado.length > 0);
    assert.ok(!mundo.registrado.join('\n').includes(privada), 'log');
    assert.ok(!mundo.registrado.join('\n').includes('disp-1'), 'la dirección del dispositivo tampoco va al log');
    assert.ok(!JSON.stringify(mundo.pedidos).includes(privada));
  });
});

await testA('avisos (rutas): suscribir valida dirección y claves, no reescribe lo igual, tope de 5; desuscribir solo escribe si estaba', async () => {
  await conAvisos({}, async ({ llamar, kv, mundo }) => {
    const s = suscriptor();
    const { keys } = s.cuerpo;
    for (const malo of [{ ...s.cuerpo, endpoint: 'https://evil.com/x' }, { ...s.cuerpo, endpoint: 'http://fcm.googleapis.com/x' }, { keys },
      { ...s.cuerpo, keys: undefined }, { ...s.cuerpo, keys: { ...keys, auth: b64(Buffer.alloc(8)) } }, { ...s.cuerpo, keys: { ...keys, p256dh: b64(Buffer.alloc(65, 4)) } },
      { ...s.cuerpo, keys: { ...keys, p256dh: 'no es base64 !' } }]) {
      assert.equal((await llamar('/api/avisos/suscribir', malo)).status, 400, JSON.stringify(malo).slice(0, 80));
    }
    assert.deepEqual([kv.escrituras.length, mundo.pedidos.length], [0, 0]);
    assert.equal((await llamar('/api/avisos/suscribir', s.cuerpo)).dispositivos, 1);
    assert.equal((await llamar('/api/avisos/suscribir', s.cuerpo)).dispositivos, 1);
    assert.equal(kv.escrituras.length, 1);
    assert.deepEqual(JSON.parse(kv.datos.get('push:subs')), [{ endpoint: s.endpoint, ...keys }]);
    for (let n = 2; n <= 7; n++) await llamar('/api/avisos/suscribir', suscriptor(n).cuerpo);
    assert.deepEqual(JSON.parse(kv.datos.get('push:subs')).map(x => x.endpoint.slice(-1)), ['3', '4', '5', '6', '7']);
    kv.escrituras.length = 0;
    assert.equal((await llamar('/api/avisos/desuscribir', { endpoint: s.endpoint })).dispositivos, 5);
    assert.equal(kv.escrituras.length, 0);
    assert.equal((await llamar('/api/avisos/desuscribir', { endpoint: suscriptor(3).endpoint })).dispositivos, 4);
    assert.equal(kv.escrituras.length, 1);
    assert.equal((await llamar('/api/avisos/desuscribir', {})).status, 400);
  });
});

await testA('cron: sin dispositivos anotados no llama a MercadoLibre ni escribe, aunque el token esté vencido', async () => {
  const s = suscriptor();
  await conAvisos({ preguntas: [preguntaML(1)], vence: Date.now() - 24 * HORA }, async ({ vuelta, llamar }) => {
    let r = await vuelta();
    assert.deepEqual([r.pedidos, r.escrituras, r.borradas], [[], [], []]);
    await llamar('/api/avisos/clave');
    await llamar('/api/avisos/suscribir', s.cuerpo);
    await llamar('/api/avisos/desuscribir', { endpoint: s.endpoint });
    r = await vuelta();
    assert.deepEqual([r.pedidos, r.escrituras], [[], []]);
  });
  await conAvisos({ sinToken: true }, async ({ anotar, vuelta }) => {
    await anotar(s);
    assert.deepEqual((await vuelta()).pedidos, [], 'sin cuenta conectada tampoco');
  });
});

await testA('cron: avisa una sola vez por pregunta, con título y comienzo, sin datos de quien pregunta; en el KV solo ids', async () => {
  const a = suscriptor(1), b = suscriptor(2, 'web.push.apple.com');
  const larga = preguntaML(1, { text: `¿Sigue   disponible?\n${'Quisiera saber si hacen envíos. '.repeat(10)}` });
  await conAvisos({ preguntas: [larga] }, async ({ mundo, kv, llamar, anotar, vuelta }) => {
    await anotar(a, b);
    await guardarReg(llamar, 'registro-taladro', { id: 'MLA100000001' });
    await kv.put('seguimiento', '{"registros":{}}');
    let r = await vuelta();
    assert.deepEqual(r.enviados.map(e => e.url).sort(), [a.endpoint, b.endpoint].sort());
    // salen en paralelo: cada envío se busca por su dirección, no por el orden
    const para = s => r.enviados.find(e => e.url === s.endpoint);
    const { init } = para(a);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual', 'una redirección no lleva el pedido a otro lado');
    assert.deepEqual([init.headers['content-encoding'], init.headers.ttl], ['aes128gcm', '86400']);
    assert.match(init.headers.authorization, /^vapid t=.+, k=/);
    const claro = descifrar(init.body, a);
    const aviso = JSON.parse(claro);
    const titulo = JSON.parse(kv.datos.get('regs'))[0].titulo;
    assert.deepEqual(Object.keys(aviso).sort(), ['registroId', 'tag', 'texto', 'titulo']);
    assert.deepEqual([aviso.titulo, aviso.registroId, aviso.tag], [titulo, 'registro-taladro', 'pregunta-9001']);
    assert.match(aviso.texto, /^Pregunta nueva: ¿Sigue disponible\? Quisiera saber.*…$/);
    assert.ok(aviso.texto.length <= 140);
    for (const dato of ['PREGUNTON', '55512345']) assert.ok(!claro.includes(dato) && !todoElKV(kv).includes(dato) && !mundo.registrado.join().includes(dato), dato);
    assert.deepEqual(JSON.parse(kv.datos.get('push:avisadas')), ['9001']);
    assert.ok(!todoElKV(kv).includes('Sigue'), 'el texto de la pregunta no se guarda');
    assert.deepEqual([r.escrituras, r.borradas], [['push:avisadas'], ['seguimiento']]);
    // la misma pregunta, todavía sin responder: ni aviso ni escritura
    r = await vuelta();
    assert.deepEqual([r.enviados.length, r.escrituras, r.borradas], [0, [], []]);
    assert.deepEqual(r.pedidos, ['GET /my/received_questions/search?status=UNANSWERED&limit=50&api_version=4']);
    // entra otra (de algo que no está en el historial: el título sale de MercadoLibre)
    mundo.preguntas = [larga, preguntaML(2)];
    r = await vuelta();
    assert.equal(r.enviados.length, 2);
    const otro = JSON.parse(descifrar(para(b).init.body, b));
    assert.deepEqual([otro.titulo, otro.registroId, otro.texto], ['Título en ML de MLA100000002', '', 'Pregunta nueva: Hola, pregunta número 2']);
    assert.deepEqual(JSON.parse(kv.datos.get('push:avisadas')), ['9001', '9002']);
    // se responde y vuelve a aparecer (listado atrasado de ML): no se repite
    mundo.preguntas = [];
    assert.deepEqual((await vuelta()).escrituras, []);
    mundo.preguntas = [larga];
    assert.equal((await vuelta()).enviados.length, 0);
  });
});

await testA('cron: 404 y 410 borran el dispositivo; si no llegó a ninguno se reintenta en la próxima vuelta', async () => {
  const [a, b, c] = [suscriptor(1), suscriptor(2), suscriptor(3)];
  await conAvisos({ preguntas: [preguntaML(1), preguntaML(2)] }, async ({ mundo, kv, anotar, vuelta }) => {
    await anotar(a, b, c);
    mundo.push = url => (url === a.endpoint ? 404 : url === b.endpoint ? 410 : 503);
    let r = await vuelta();
    assert.equal(r.enviados.length, 4, 'a las dadas de baja no se les manda la segunda');
    assert.deepEqual(JSON.parse(kv.datos.get('push:subs')).map(s => s.endpoint), [c.endpoint]);
    assert.equal(kv.datos.get('push:avisadas'), undefined);
    assert.deepEqual(r.escrituras, ['push:subs']);
    for (const falla of [429, 400, 403, 302, 'red']) {
      mundo.push = () => falla;
      r = await vuelta();
      assert.deepEqual([r.enviados.length, r.escrituras], [2, []], String(falla));
    }
    mundo.push = () => 201;
    r = await vuelta();
    assert.deepEqual([r.enviados.length, JSON.parse(kv.datos.get('push:avisadas'))], [2, ['9001', '9002']]);
    assert.equal((await vuelta()).enviados.length, 0);
  });
});

await testA('cron: hasta 5 preguntas por vuelta, las más viejas primero, y entra en los pedidos de un Worker', async () => {
  const preguntas = Array.from({ length: 8 }, (_, i) => preguntaML(8 - i));
  await conAvisos({ preguntas }, async ({ kv, anotar, vuelta }) => {
    await anotar(...[1, 2, 3, 4, 5].map(n => suscriptor(n)));
    let r = await vuelta();
    assert.equal(r.enviados.length, 25);
    assert.ok(r.pedidos.length <= 45, `${r.pedidos.length} pedidos`);
    assert.deepEqual(JSON.parse(kv.datos.get('push:avisadas')), ['9001', '9002', '9003', '9004', '9005']);
    r = await vuelta();
    assert.equal(r.enviados.length, 15);
    assert.deepEqual(r.escrituras, ['push:avisadas']);
  });
  await conAvisos({}, async ({ env, kv }) => {
    await kv.put('push:avisadas', JSON.stringify(Array.from({ length: 500 }, (_, i) => `v${i}`)));
    const s = suscriptor();
    globalThis.fetch = async () => new Response(null, { status: 201 });
    await AV.avisar(env, [{ endpoint: s.endpoint, ...s.cuerpo.keys }], await WP.generarVapid(), [{ id: 1, aviso: { titulo: 't' } }]);
    const ids = JSON.parse(kv.datos.get('push:avisadas'));
    assert.deepEqual([ids.length, ids[0], ids.at(-1)], [500, 'v1', '1']);
  });
});

await testA('cron: fallas de MercadoLibre o del historial no rompen ni marcan; el título es un extra', async () => {
  const s = suscriptor();
  await conAvisos({ preguntas: [preguntaML(1)], ml: ruta => (ruta.startsWith('/my/') ? { status: 500, cuerpo: { message: 'boom' } } : null) }, async ({ mundo, kv, anotar, vuelta }) => {
    await anotar(s);
    let r = await vuelta();
    assert.deepEqual([r.enviados.length, r.escrituras], [0, ['push:fallo']]);
    assert.ok(mundo.registrado.some(l => l.startsWith('avisos 500')));
    mundo.ml = ruta => (ruta.startsWith('/items') ? { status: 500, cuerpo: {} } : null);
    r = await vuelta();
    assert.equal(JSON.parse(descifrar(r.enviados[0].init.body, s)).titulo, 'Tu publicación');
    assert.deepEqual(JSON.parse(kv.datos.get('push:avisadas')), ['9001']);
  });
});

await testA('cron: si la revisión falla, Ajustes recibe el motivo hasta que vuelva a andar, sin escribir de más', async () => {
  const s = suscriptor();
  await conAvisos({}, async ({ mundo, llamar, anotar, vuelta }) => {
    await anotar(s);
    mundo.ml = ruta => (ruta.includes('questions') ? { status: 403, cuerpo: { message: 'forbidden' } } : null);
    let r = await vuelta();
    assert.deepEqual(r.escrituras, ['push:fallo']);
    const motivo = (await llamar('/api/avisos/clave')).fallo;
    assert.match(motivo, /preguntas/i);
    r = await vuelta();
    assert.deepEqual(r.escrituras, [], 'el mismo motivo no se vuelve a escribir');
    mundo.ml = () => null;
    r = await vuelta();
    assert.deepEqual(r.borradas, ['push:fallo']);
    assert.ok(!('fallo' in await llamar('/api/avisos/clave')));
    r = await vuelta();
    assert.deepEqual([r.escrituras, r.borradas], [[], []]);
  });
});

test('cron: cuándo usa, renueva o deja el token', () => {
  const m = falta => AV.momentoDelToken(1e12 + falta * 60e3, 1e12);
  assert.deepEqual([300, 23, 22, 12, 3, 2, 1, 0, -5, -15, -16, -600].map(m),
    ['usar', 'usar', 'renovar', 'renovar', 'renovar', 'esperar', 'esperar', 'esperar', 'esperar', 'esperar', 'renovar', 'renovar']);
  assert.ok(AV.ADELANTO - AV.MARGEN >= 2 * 10 * 60e3, 'con una vuelta cada 10 minutos entran dos intentos');
});

await testA('cron: renueva el token por adelantado una sola vez; en el momento de la app no toca nada', async () => {
  const s = suscriptor();
  await conAvisos({ preguntas: [preguntaML(1)], vence: Date.now() + 12 * 60e3 }, async ({ mundo, kv, anotar, vuelta, llamar }) => {
    await anotar(s);
    let r = await vuelta();
    assert.equal(r.pedidos[0], 'POST /oauth/token');
    assert.deepEqual([mundo.refrescos, r.enviados.length, JSON.parse(kv.datos.get('ml:tokens')).refresh_token], [1, 1, 'r2']);
    await llamar('/api/preguntas');
    r = await vuelta();
    assert.deepEqual([mundo.refrescos, r.escrituras], [1, []], 'ni la app ni la vuelta siguiente renuevan de nuevo');
  });
  for (const vence of [Date.now() + 60e3, Date.now() - 5 * 60e3]) {
    await conAvisos({ preguntas: [preguntaML(1)], vence }, async ({ mundo, anotar, vuelta }) => {
      await anotar(s);
      const r = await vuelta();
      assert.deepEqual([r.pedidos, r.escrituras, mundo.refrescos], [[], [], 0]);
    });
  }
  // Falla el adelantado: el token viejo todavía sirve, así que se avisa igual y no se reintenta en la misma vuelta.
  await conAvisos({ preguntas: [preguntaML(1)], vence: Date.now() + 12 * 60e3, ml: ruta => (ruta === '/oauth/token' ? { status: 500, cuerpo: { error: 'x' } } : null) }, async ({ mundo, anotar, vuelta }) => {
    await anotar(s);
    const r = await vuelta();
    assert.equal(r.pedidos.filter(p => p.includes('/oauth/token')).length, 1);
    assert.equal(r.enviados.length, 1);
    // aunque se siga con el token viejo, la falla del renovado queda en el log: solo el motivo, nunca un token
    const lineas = mundo.registrado.filter(l => l.startsWith('token: falló la renovación'));
    assert.equal(lineas.length, 1, mundo.registrado.join(' | '));
    assert.match(lineas[0], /MercadoLibre no dio el token: x/);
    assert.ok(!mundo.registrado.join('\n').match(/viejo|r1|nuevo|secreto|sec\b/), 'el log no lleva tokens ni claves');
  });
});

await testA('cron: si el KV no deja anotar las avisadas se reintenta una vez, queda en el log y los dispositivos de baja se borran igual', async () => {
  const a = suscriptor(1), b = suscriptor(2);
  const baja = u => (u === b.endpoint ? 410 : 201);
  // falla una sola vez: el reintento la anota y la vuelta siguiente no repite el aviso
  await conAvisos({ preguntas: [preguntaML(1)], push: baja }, async ({ mundo, kv, anotar, vuelta }) => {
    await anotar(a, b);
    const put = kv.put.bind(kv);
    let fallas = 1;
    kv.put = async (k, v, o) => { if (k === 'push:avisadas' && fallas-- > 0) throw new Error('KV caído'); return put(k, v, o); };
    let r = await vuelta();
    assert.equal(r.enviados.length, 2);
    assert.deepEqual(JSON.parse(kv.datos.get('push:avisadas')), ['9001']);
    assert.deepEqual(JSON.parse(kv.datos.get('push:subs')).map(x => x.endpoint), [a.endpoint], 'el dispositivo dado de baja se borró');
    assert.equal(mundo.registrado.filter(l => l.startsWith('avisos: no se pudieron anotar')).length, 1);
    r = await vuelta();
    assert.equal(r.enviados.length, 0, 'anotada: no se repite');
  });
  // falla las dos veces: no rompe la vuelta, deja dos líneas en el log, borra igual a los de baja y avisa por única vez más en la próxima
  await conAvisos({ preguntas: [preguntaML(1)], push: baja }, async ({ mundo, kv, anotar, vuelta }) => {
    await anotar(a, b);
    const put = kv.put.bind(kv);
    let cae = true;
    kv.put = async (k, v, o) => { if (k === 'push:avisadas' && cae) throw new Error('KV caído'); return put(k, v, o); };
    let r = await vuelta();
    assert.equal(r.enviados.length, 2);
    assert.equal(kv.datos.get('push:avisadas'), undefined);
    assert.deepEqual(JSON.parse(kv.datos.get('push:subs')).map(x => x.endpoint), [a.endpoint]);
    const lineas = mundo.registrado.filter(l => l.startsWith('avisos: no se pudieron anotar'));
    assert.deepEqual(lineas.map(l => /intento (\d)/.exec(l)[1]), ['1', '2']);
    assert.ok(lineas.every(l => l.includes('KV caído')));
    assert.ok(!mundo.registrado.some(l => l.startsWith('avisos 500')), 'no se confunde con una falla de MercadoLibre');
    cae = false;
    r = await vuelta();
    assert.equal(r.enviados.length, 1, 'sin anotar, la vuelta siguiente repite el aviso (al dispositivo que queda)');
    assert.deepEqual(JSON.parse(kv.datos.get('push:avisadas')), ['9001']);
  });
});

await testA('cron: con el token abandonado, el cron y la app a la vez comparten UN solo refresco', async () => {
  const s = suscriptor();
  await conAvisos({ preguntas: [preguntaML(1)], vence: Date.now() - HORA }, async ({ mundo, anotar, vuelta, llamar }) => {
    await anotar(s);
    const [r, app] = await Promise.all([vuelta(), llamar('/api/preguntas'), llamar('/api/preguntas')]);
    assert.deepEqual([mundo.refrescos, app.status, r.enviados.length], [1, 200, 1]);
  });
});

await testA('/api/avisos/prueba: manda solo a un dispositivo anotado; dado de baja lo borra; si el servicio falla lo dice', async () => {
  const a = suscriptor(1), b = suscriptor(2);
  await conAvisos({}, async ({ llamar, anotar, mundo, kv }) => {
    await anotar(a, b);
    for (const cuerpo of [{}, { endpoint: 'https://evil.com/x' }, { endpoint: suscriptor(9).endpoint }]) assert.equal((await llamar('/api/avisos/prueba', cuerpo)).status, 410);
    assert.equal(mundo.enviados.length, 0);
    assert.equal((await llamar('/api/avisos/prueba', { endpoint: b.endpoint })).ok, true);
    assert.deepEqual(mundo.enviados.map(e => e.url), [b.endpoint]);
    assert.equal(JSON.parse(descifrar(mundo.enviados[0].init.body, b)).prueba, true);
    mundo.push = () => 500;
    const mal = await llamar('/api/avisos/prueba', { endpoint: b.endpoint });
    assert.equal(mal.status, 502);
    assert.match(mal.error, /no aceptó el aviso \(500\)/);
    mundo.push = () => 410;
    assert.equal((await llamar('/api/avisos/prueba', { endpoint: b.endpoint })).status, 410);
    assert.deepEqual(JSON.parse(kv.datos.get('push:subs')).map(s => s.endpoint), [a.endpoint]);
    assert.ok(!mundo.pedidos.some(p => !p.startsWith('PUSH ')), 'no se le pide nada a MercadoLibre');
  });
});

/** El sw.js REAL con un entorno de service worker de mentira. */
function montarSW(ventanas = []) {
  const manejadores = {}, mostradas = [], abiertas = [];
  const self = { addEventListener: (n, f) => { manejadores[n] = f; }, skipWaiting() {},
    registration: { scope: 'https://app.test/', showNotification: async (titulo, op) => mostradas.push({ titulo, ...op }) },
    clients: { matchAll: async () => ventanas, openWindow: async u => abiertas.push(u), claim() {} } };
  vm.runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), { self, URL, encodeURIComponent, caches: {}, location: { origin: 'https://app.test' } });
  const disparar = async (nombre, evento) => { let espera; manejadores[nombre]({ ...evento, waitUntil: p => { espera = p; } }); await espera; };
  const tocar = async data => { let cerrada = false; await disparar('notificationclick', { notification: { data, close: () => { cerrada = true; } } }); assert.equal(cerrada, true); };
  return { mostradas, abiertas, disparar, tocar };
}
const ventanaSW = url => ({ url, mensajes: [], foco: 0, postMessage(m) { this.mensajes.push({ ...m }); }, focus() { this.foco++; } });

await testA('sw.js: muestra el aviso (también si llega ilegible) y al tocarlo abre la app en las preguntas', async () => {
  const sw = montarSW();
  await sw.disparar('push', { data: { json: () => ({ titulo: 'Taladro', texto: 'Pregunta nueva: ¿hay?', tag: 'pregunta-1', registroId: 'reg-1' }) } });
  assert.deepEqual([sw.mostradas[0].titulo, sw.mostradas[0].body, sw.mostradas[0].tag, sw.mostradas[0].data.registroId], ['Taladro', 'Pregunta nueva: ¿hay?', 'pregunta-1', 'reg-1']);
  await sw.disparar('push', { data: { json: () => { throw new Error('no es JSON'); } } });
  await sw.disparar('push', { data: null });
  assert.deepEqual(sw.mostradas.slice(1).map(m => [m.titulo, m.body]), Array(2).fill(['VendeloYa', 'Tenés novedades en tu cuenta.']));
  await sw.tocar({ registroId: 'reg-1' });
  await sw.tocar({ registroId: '' });
  await sw.tocar({ prueba: true });
  assert.deepEqual(sw.abiertas, ['./?preguntas=reg-1', './?preguntas=', './']);

  const demo = ventanaSW('https://app.test/?demo=1'), ajena = ventanaSW('https://otra.test/'), app = ventanaSW('https://app.test/index.html');
  const abierta = montarSW([demo, ajena, app]);
  await abierta.tocar({ registroId: 'reg-2' });
  await abierta.tocar({ prueba: true });
  assert.deepEqual([app.mensajes, app.foco, abierta.abiertas], [[{ tipo: 'abrir-preguntas', registroId: 'reg-2' }], 2, []]);
  assert.deepEqual([demo.foco, ajena.foco], [0, 0]);
});

/** Ajustes: el avisos.js REAL contra un navegador de mentira. `pasos` anota el orden de lo que pasa. */
function montarAvisos({ permiso = 'default', responde = 'granted', soporte = true, demo = false, clave = true, suscripta = null, falla = {}, claveW = b64(Buffer.alloc(65, 4)) } = {}) {
  const els = new Map(), pasos = [], llamadas = [];
  const $ = id => { if (!els.has(id)) els.set(id, { textContent: '', hidden: true, disabled: false }); return els.get(id); };
  let actual = null;
  const nuevaSub = (claveBytes, endpoint = 'https://fcm.googleapis.com/fcm/send/x') => ({ endpoint, options: { applicationServerKey: claveBytes },
    toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { pasos.push('baja'); actual = null; return true; } });
  if (suscripta) actual = nuevaSub(new Uint8Array(deB64(suscripta)).buffer);
  const registro = { pushManager: { getSubscription: async () => actual,
    subscribe: async op => { pasos.push('suscribe'); assert.equal(op.userVisibleOnly, true); actual = nuevaSub(op.applicationServerKey.buffer); return actual; } } };
  const ventana = soporte ? { PushManager: {}, Notification: { permission: permiso, requestPermission: async () => { pasos.push('permiso'); ventana.Notification.permission = responde; return responde; } } } : {};
  const navegador = soporte ? { serviceWorker: { getRegistration: async () => registro, register: async () => registro, ready: Promise.resolve(registro) } } : {};
  const servidor = { fallo: '' };
  const api = async (ruta, cuerpo) => {
    pasos.push(ruta); llamadas.push({ ruta, cuerpo });
    if (falla[ruta]) throw falla[ruta];
    return ruta === '/api/avisos/clave' ? { clave: claveW, ...(servidor.fallo ? { fallo: servidor.fallo } : {}) } : { ok: true };
  };
  const d = AvisosVY.crearAvisos({ $, api, demo, hayClave: () => clave, navegador, ventana, espera: 50 });
  const botones = () => ['activar', 'desactivar', 'probar'].filter(b => !$(`avisos-${b}`).hidden);
  return { d, $, servidor, pasos, llamadas, botones, sub: () => actual, estado: () => $('avisos-estado').textContent, mensaje: () => $('avisos-mensaje').textContent, claveW };
}

await testA('avisos (Ajustes): el permiso se pide solo al tocar Activar, antes que nada; queda suscripto y anotado', async () => {
  const m = montarAvisos();
  await m.d.sincronizar();
  await m.d.alAbrirAjustes();
  assert.deepEqual([m.pasos, m.botones()], [[], ['activar']]);
  const activando = m.d.activar();
  assert.deepEqual(m.pasos, ['permiso'], 'pegado al toque, sin esperar nada antes');
  m.d.activar();
  await activando;
  assert.deepEqual(m.pasos, ['permiso', '/api/avisos/clave', 'suscribe', '/api/avisos/suscribir']);
  assert.deepEqual(m.llamadas[1].cuerpo, { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'p', auth: 'a' }, tipos: { preguntas: true, ventas: true, mensajes: true } });
  assert.deepEqual(m.botones(), ['desactivar', 'probar']);
  assert.match(m.estado(), /activados en este dispositivo/);
  assert.match(m.mensaje(), /Listo/);
  await m.d.probar();
  assert.deepEqual(m.llamadas.at(-1), { ruta: '/api/avisos/prueba', cuerpo: { endpoint: 'https://fcm.googleapis.com/fcm/send/x' } });
  assert.match(m.mensaje(), /prueba enviado/);
  await m.d.desactivar();
  assert.deepEqual(m.pasos.slice(-2), ['/api/avisos/desuscribir', 'baja']);
  assert.deepEqual([m.sub(), m.botones()], [null, ['activar']]);
});

await testA('avisos (Ajustes): sin soporte, bloqueado, sin permiso o sin clave: mensaje claro y nada se anota', async () => {
  const sin = montarAvisos({ soporte: false });
  await sin.d.alAbrirAjustes(); await sin.d.activar(); await sin.d.alCerrarSesion();
  assert.match(sin.estado(), /no permite recibir avisos.*iPhone/);
  assert.deepEqual([sin.pasos, sin.botones()], [[], []]);
  const bloqueado = montarAvisos({ permiso: 'denied', responde: 'denied' });
  await bloqueado.d.alAbrirAjustes();
  assert.match(bloqueado.estado(), /bloqueados/);
  assert.deepEqual([bloqueado.pasos, bloqueado.botones()], [[], []]);
  const niega = montarAvisos({ responde: 'denied' });
  await niega.d.activar();
  assert.match(niega.estado(), /bloqueados/);
  assert.deepEqual(niega.pasos, ['permiso']);
  const cierra = montarAvisos({ responde: 'default' });
  await cierra.d.activar();
  assert.match(cierra.mensaje(), /No diste el permiso/);
  assert.deepEqual([cierra.pasos, cierra.botones()], [['permiso'], ['activar']]);
  const sinClave = montarAvisos({ clave: false });
  await sinClave.d.alAbrirAjustes(); await sinClave.d.activar(); await sinClave.d.sincronizar();
  assert.match(sinClave.estado(), /clave de la app/);
  assert.deepEqual(sinClave.pasos, []);
});

await testA('avisos (Ajustes): en el demo no se pide permiso, no se suscribe ni se llama a nada', async () => {
  const m = montarAvisos({ demo: true });
  await m.d.alAbrirAjustes(); await m.d.activar();
  assert.deepEqual(m.botones(), ['desactivar', 'probar']);
  await m.d.probar(); await m.d.desactivar(); await m.d.sincronizar(); await m.d.alCerrarSesion();
  assert.deepEqual([m.pasos, m.botones()], [[], ['activar']]);
  assert.match(m.estado(), /Modo demo/);
});

await testA('avisos (Ajustes): si la revisión de preguntas viene fallando lo dice, en vez de darlos por andando', async () => {
  const m = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 4)) });
  m.servidor.fallo = 'MercadoLibre no dio el token: invalid_grant';
  await m.d.alAbrirAjustes();
  assert.match(m.estado(), /activados en este dispositivo, pero la última revisión falló.*invalid_grant/);
  assert.deepEqual(m.botones(), ['desactivar', 'probar']);
  m.servidor.fallo = '';
  await m.d.alAbrirAjustes();
  assert.equal(m.estado(), AvisosVY.TEXTOS.activos);
  const nuevo = montarAvisos();
  nuevo.servidor.fallo = 'La cuenta de MercadoLibre no está conectada.';
  await nuevo.d.activar();
  assert.match(nuevo.estado(), /pero la última revisión falló.*no está conectada/);
});

await testA('avisos (Ajustes): fallas y estados viejos no dejan el dispositivo a medias', async () => {
  const mal = montarAvisos({ falla: { '/api/avisos/suscribir': new Error('Clave incorrecta.') } });
  await mal.d.activar();
  assert.deepEqual([mal.sub(), mal.botones()], [null, ['activar']]);
  assert.match(mal.mensaje(), /No se pudieron activar los avisos: Clave incorrecta/);
  const vieja = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 9)) });
  await vieja.d.activar();
  assert.deepEqual(vieja.pasos.slice(1), ['/api/avisos/clave', 'baja', 'suscribe', '/api/avisos/suscribir']);
  const cambio = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 9)) });
  await cambio.d.sincronizar();
  assert.deepEqual(cambio.pasos, ['/api/avisos/clave', 'baja']);
  const igual = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 4)) });
  await igual.d.sincronizar();
  assert.deepEqual(igual.pasos, ['/api/avisos/clave', '/api/avisos/suscribir']);
  const sinRed = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 4)), falla: { '/api/avisos/desuscribir': new Error('sin señal') } });
  await sinRed.d.desactivar();
  assert.equal(sinRed.sub(), null);
  const caida = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 4)), falla: { '/api/avisos/prueba': errorHTTP('dado de baja', 410) } });
  await caida.d.probar();
  assert.deepEqual([caida.sub(), caida.mensaje(), caida.botones()], [null, 'dado de baja', ['activar']]);
  const sigue = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 4)), falla: { '/api/avisos/prueba': errorHTTP('se cayó', 502) } });
  await sigue.d.probar();
  assert.deepEqual([!!sigue.sub(), sigue.mensaje()], [true, 'se cayó']);
  // lo que está en vuelo al abrir la app no vuelve a anotar lo que se desactiva enseguida
  const juntos = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 4)) });
  await Promise.all([juntos.d.sincronizar(), juntos.d.desactivar()]);
  assert.deepEqual(juntos.pasos, ['/api/avisos/clave', '/api/avisos/suscribir', '/api/avisos/desuscribir', 'baja']);
  const sale = montarAvisos({ permiso: 'granted', suscripta: b64(Buffer.alloc(65, 4)), clave: false });
  await sale.d.alCerrarSesion();
  assert.deepEqual([sale.pasos, sale.sub()], [['baja'], null]);
});

test('avisos (al tocar uno): abre esa publicación sin pisar una respuesta a medio escribir', () => {
  assert.equal(AvisosVY.destinoDeAviso('?demo=1'), null);
  assert.deepEqual(AvisosVY.destinoDeAviso('?preguntas=reg-1'), { registroId: 'reg-1', resto: '' });
  assert.deepEqual(AvisosVY.destinoDeAviso('?demo=1&preguntas='), { registroId: '', resto: '?demo=1' });
  const abiertas = [], recargas = [], toasts = [], textareas = [];
  const panel = { open: false, querySelectorAll: () => textareas, append() {}, addEventListener() {} };
  const pub = { reg: null, ocupado: false };
  const regs = [{ id: 'a', estado: 'publicada' }, { id: 'b', estado: 'publicada' }, { id: 'c', estado: 'borrador' }];
  const abrir = AvisosVY.crearApertura({ $: () => panel, pub, toast: t => toasts.push(t), registros: () => regs,
    abrirPublicacion: r => abiertas.push(r.id), cargarPreguntasDe: id => recargas.push(id), sinGuardar: () => false });
  abrir('a'); abrir(''); abrir('c'); abrir('no-esta');
  assert.deepEqual([abiertas, toasts.length], [['a'], 3]);
  assert.match(toasts[0], /Importar de MercadoLibre/);
  Object.assign(panel, { open: true }); pub.reg = regs[0];
  abrir('a'); abrir('b');
  assert.deepEqual([recargas, abiertas], [['a'], ['a', 'b']]);
  textareas.push({ value: 'te contesto…' });
  abrir('a'); abrir('b');
  textareas[0].value = '  ';
  pub.ocupado = true; abrir('b');
  assert.deepEqual([recargas.length, abiertas.length, toasts.length], [1, 2, 6]);
});

/** El panel REAL (panel.js) con el diálogo abierto y, encima, el "tocar un aviso" REAL de avisos.js. */
function montarAvisoSobrePanel(opciones = {}) {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, ...opciones });
  m.historialVista.seguimiento.B = { mlId: 'MLB1', estado: 'activa', precio: 777, disponibles: 2 };
  const abiertas = [], recargas = [], avisos = [];
  const dialogo = m.$('pub'), cartel = m.$('toast');
  const $ = id => id === 'pub-preguntas' ? { querySelectorAll: () => [] } : m.$(id);
  const abrir = AvisosVY.crearApertura({ $, pub: m.pub, toast: t => { avisos.push(t); m.donde.push(cartel.parentNode); }, registros: () => [regA, regB].map(r => ({ ...r, estado: 'publicada' })),
    sinGuardar: m.panel.sinGuardar, cargarPreguntasDe: id => recargas.push(id),
    abrirPublicacion: async r => { abiertas.push(r.id); await m.panel.abrir(r); await tick(); } });
  /** Toca el aviso de otra publicación y dice si se cambió a ella. */
  const tocarB = async () => { const antes = abiertas.length; await abrir('B'); return abiertas.length > antes; };
  return { ...m, abrir, tocarB, abiertas, recargas, avisos, dialogo, cartel };
}
const ESCRITO = { precio: '1234', stock: '9', descripcion: 'a medio escribir' };

for (const [campo, valor] of Object.entries(ESCRITO)) {
  await testA(`avisos (al tocar uno): con ${campo} sin guardar no cambia de publicación y avisa`, async () => {
    const m = montarAvisoSobrePanel();
    await abrirCon(m, regA, segA());
    m.$(`pub-${campo}`).value = valor;
    assert.equal(await m.tocarB(), false);
    assert.equal(m.pub.reg.id, 'A');
    assert.equal(m.$(`pub-${campo}`).value, valor, 'lo escrito sigue ahí');
    assert.equal(m.avisos.length, 1);
    assert.match(m.avisos[0], /sin guardar: guardalos, o cerrá esta publicación para descartarlos/);
  });
}

await testA('avisos (al tocar uno): sin cambios abre normal, con la ficha cargada, demorada o caída (cargar los campos no es un cambio)', async () => {
  const m = montarAvisoSobrePanel();
  await abrirCon(m, regA, segA());
  assert.equal(m.$('pub-descripcion').value, 'vieja A');
  assert.equal(await m.tocarB(), true);
  assert.equal(await (async () => { await m.abrir('A'); return m.pub.reg.id; })(), 'A', 'y de vuelta');
  assert.deepEqual([m.abiertas, m.avisos], [['B', 'A'], []]);

  const tarde = montarAvisoSobrePanel();
  const soltar = tarde.retener('ficha:A');
  await abrirCon(tarde, regA, segA());
  assert.equal(tarde.panel.sinGuardar(), false, 'antes de que llegue la ficha');
  soltar();
  await tick();
  assert.equal(tarde.$('pub-descripcion').value, 'vieja A');
  assert.equal(await tarde.tocarB(), true, 'cuando llega tampoco cuenta');

  const caida = montarAvisoSobrePanel({ fichaCaida: true });
  await abrirCon(caida, regA, null);   // sin ficha ni seguimiento: precio del historial, stock vacío
  assert.equal(await caida.tocarB(), true);

  // un textarea de verdad cambia \r\n por \n al asignarle el texto: eso no es algo que haya escrito la persona
  const saltos = montarAvisoSobrePanel({ fichas: { A: { ...fichaA(), publicacion: { descripcion: 'uno\r\ndos' } }, B: fichaB() } });
  let texto = '';
  Object.defineProperty(saltos.$('pub-descripcion'), 'value', { get: () => texto, set: v => { texto = String(v).replace(/\r\n?/g, '\n'); } });
  await abrirCon(saltos, regA, segA());
  assert.equal(saltos.$('pub-descripcion').value, 'uno\ndos');
  assert.equal(await saltos.tocarB(), true);
});

await testA('avisos (al tocar uno): después de guardar abre normal (con varios talles y con una sola publicación)', async () => {
  const unaSola = { A: { ...fichaA(), ml: { items: [{ id: 'MLA1' }] } }, B: fichaB() };
  const casos = [['varios talles', {}, segA()], ['una sola', { fichas: unaSola }, { mlId: 'MLA1', estado: 'activa', precio: 1000, disponibles: 5 }]];
  for (const [caso, opciones, seg] of casos) {
    for (const [campo, valor] of Object.entries(ESCRITO)) {
      const m = montarAvisoSobrePanel(opciones);
      await abrirCon(m, regA, seg);
      m.$(`pub-${campo}`).value = valor;
      await m.panel.accion(campo, { [campo]: campo === 'descripcion' ? valor : Number(valor) });
      assert.equal(await m.tocarB(), true, `${caso}: ${campo} guardado`);
    }
  }
  // la descripción vuelve limpia de MercadoLibre: lo que queda en el campo es lo guardado
  const limpia = montarAvisoSobrePanel();
  await abrirCon(limpia, regA, segA());
  limpia.$('pub-descripcion').value = '  nueva  ';
  await limpia.panel.accion('descripcion', { descripcion: '  nueva  ' });
  assert.equal(limpia.$('pub-descripcion').value, 'nueva');
  assert.equal(await limpia.tocarB(), true);
});

await testA('avisos (al tocar uno): guardar un campo no da por guardados los otros, ni un guardado que falló (todo o parte)', async () => {
  const otro = montarAvisoSobrePanel();
  await abrirCon(otro, regA, segA());
  otro.$('pub-descripcion').value = 'a medio escribir';
  otro.$('pub-precio').value = '1234';
  await otro.panel.accion('precio', { precio: 1234 });
  assert.equal(await otro.tocarB(), false, 'la descripción sigue pendiente');
  await otro.panel.accion('pausar');
  assert.equal(await otro.tocarB(), false, 'pausar no guarda nada de lo escrito');

  for (const fallan of [['MLA1', 'MLA2', 'MLA3'], ['MLA2']]) {
    for (const [campo, valor] of Object.entries(ESCRITO)) {
      const m = montarAvisoSobrePanel({ fallan });
      await abrirCon(m, regA, segA());
      m.$(`pub-${campo}`).value = valor;
      await m.panel.accion(campo, { [campo]: campo === 'descripcion' ? valor : Number(valor) });
      assert.equal(await m.tocarB(), false, `${campo} con ${fallan.length} fallo(s)`);
    }
  }
});

await testA('avisos (al tocar uno): lo escrito mientras se guarda sigue pendiente, y el guardado de A no toca lo pendiente de B', async () => {
  const m = montarAvisoSobrePanel();
  await abrirCon(m, regA, segA());
  m.$('pub-precio').value = '1234';
  const soltar = m.retener('MLA2');
  const guardando = m.panel.accion('precio', { precio: 1234 });
  await tick();
  m.$('pub-precio').value = '12345';   // siguió escribiendo
  soltar();
  await guardando;
  assert.equal(await m.tocarB(), false);

  const n = montarAvisoSobrePanel();
  await abrirCon(n, regA, segA());
  const soltarA = n.retener('MLA2');
  const deA = n.panel.accion('precio', { precio: 1234 });
  await tick();
  await n.panel.abrir(regB);
  await tick();
  soltarA();
  await deA;
  assert.equal(n.panel.sinGuardar(), false, 'B está como se cargó');
  n.$('pub-precio').value = '888';
  assert.equal(n.panel.sinGuardar(), true);
});

await testA('avisos (al tocar uno): descartar (volver al valor de antes, o cerrar la publicación) deja abrir normal', async () => {
  const m = montarAvisoSobrePanel();
  await abrirCon(m, regA, segA());
  for (const [campo, valor] of Object.entries(ESCRITO)) {
    const antes = m.$(`pub-${campo}`).value;
    m.$(`pub-${campo}`).value = valor;
    m.$(`pub-${campo}`).value = antes;
  }
  assert.equal(await m.tocarB(), true, 'volvió al valor de antes');
  m.$('pub-precio').value = '1234';
  m.dialogo.cerrar();   // cerró la publicación: lo escrito se descartó a propósito
  await m.abrir('A');
  assert.equal(m.pub.reg.id, 'A');
  assert.equal(await m.tocarB(), true, 'y la recién abierta no arrastra nada');
  assert.deepEqual(m.avisos, []);
});

await testA('avisos (al tocar uno): con el panel abierto el cartel se ve (va adentro del diálogo) y al cerrarlo vuelve a su lugar', async () => {
  const m = montarAvisoSobrePanel();
  await abrirCon(m, regA, segA());
  m.$('pub-precio').value = '1234';
  await m.tocarB();
  assert.strictEqual(m.cartel.parentNode, m.dialogo);
  await m.tocarB();   // un segundo aviso no lo deja perdido adentro
  m.dialogo.cerrar();
  assert.strictEqual(m.cartel.parentNode, m.pagina);
});

await testA('avisos (al tocar uno): el de la misma publicación que se edita recarga las preguntas sin tocar lo escrito', async () => {
  const m = montarAvisoSobrePanel();
  await abrirCon(m, regA, segA());
  for (const [campo, valor] of Object.entries(ESCRITO)) m.$(`pub-${campo}`).value = valor;
  await m.abrir('A');
  assert.deepEqual([m.recargas, m.abiertas, m.avisos], [['A'], [], []]);
  for (const [campo, valor] of Object.entries(ESCRITO)) assert.equal(m.$(`pub-${campo}`).value, valor);
});

test('avisos está cableado: index.html, app.js, sw.js y wrangler.toml', () => {
  const lee = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  const html = lee('../index.html'), sw = lee('../sw.js'), front = lee('../avisos.js');
  for (const id of ['avisos-estado', 'avisos-activar', 'avisos-desactivar', 'avisos-probar', 'avisos-mensaje']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.ok(html.indexOf('src="avisos.js') > 0 && html.indexOf('src="avisos.js') < html.indexOf('src="app.js'));
  assert.match(sw, /'avisos\.js\?v=\d+'/);
  assert.ok(fuenteApp.includes('sinGuardar: panel.sinGuardar'), 'tocar un aviso mira lo que está sin guardar en el panel');
  for (const [id, fn] of [['avisos-activar', 'activar'], ['avisos-desactivar', 'desactivar'], ['avisos-probar', 'probar']]) {
    assert.ok(fuenteApp.includes(`$('${id}').addEventListener('click', avisosPush.${fn});`), id);
  }
  for (const pedazo of ['avisosPush.alAbrirAjustes();', 'avisosPush.alCerrarSesion();', 'avisosPush.sincronizar();', 'AvisosVY.destinoDeAviso(location.search)', "e.data?.tipo !== 'abrir-preguntas'"]) assert.ok(fuenteApp.includes(pedazo), pedazo);
  assert.equal(front.match(/requestPermission\(/g).length, 1);
  assert.doesNotMatch(fuenteApp, /requestPermission/);
  assert.match(lee('./wrangler.toml'), /^\[triggers\]\r?\ncrons = \["\*\/10 \* \* \* \*"\]/m);
});

/* ---------- panel: lo escrito mientras llega la ficha o la respuesta, y el cartel con el panel abierto ---------- */

const AVISO_FICHA = /^Dejé lo que escribiste en la descripción/;
const DESPUES = / Lo que escribiste después sigue sin guardar\.$/;
const unaA = () => ({ ...fichaA(), ml: { items: [{ id: 'MLA1' }] } });
const segUnaA = () => ({ mlId: 'MLA1', estado: 'activa', precio: 1000, disponibles: 5 });
/** Abre A con la ficha demorada: devuelve el panel y cómo hacer que llegue. */
async function conFichaDemorada(opciones = {}) {
  const m = montarAvisoSobrePanel(opciones);
  const soltar = m.retener('ficha:A');
  await abrirCon(m, regA, segA());
  return { ...m, llega: async () => { soltar(); await tick(); await tick(); } };
}
const escribir = (m, campo, valor) => { m.$(`pub-${campo}`).value = valor; };
const loQueDice = (m, campo) => m.$(`pub-${campo}`).value;

await testA('panel (ficha tardía): lo escrito en la descripción antes de que llegue no se pisa, queda sin guardar y se avisa', async () => {
  const m = await conFichaDemorada();
  escribir(m, 'descripcion', 'mi texto');
  await m.llega();
  assert.equal(loQueDice(m, 'descripcion'), 'mi texto');
  assert.equal(m.panel.sinGuardar(), true);
  assert.equal(m.toasts.length, 1);
  assert.match(m.toasts[0], AVISO_FICHA);
  assert.strictEqual(m.donde[0], m.dialogo, 'el aviso se ve con el panel abierto');
  assert.deepEqual([m.pub.ficha.id, m.pub.items.length], ['A', 3], 'el resto de la ficha sí entra');
  assert.equal(await m.tocarB(), false, 'tocar un aviso no la descarta');
  await m.panel.accion('descripcion', { descripcion: 'mi texto' });
  assert.equal(m.panel.sinGuardar(), false, 'guardando se resuelve');
  assert.equal(m.borradores().at(-1).cuerpo.publicacion.descripcion, 'mi texto');
});

await testA('panel (ficha tardía): sin nada propio que conservar entra normal y sin aviso (borrado lo escrito, o igual a la que había)', async () => {
  const borrado = await conFichaDemorada();
  escribir(borrado, 'descripcion', 'x');
  escribir(borrado, 'descripcion', '');
  await borrado.llega();
  assert.deepEqual([loQueDice(borrado, 'descripcion'), borrado.panel.sinGuardar(), borrado.toasts], ['vieja A', false, []]);
  const igual = await conFichaDemorada({ fichas: { A: { ...fichaA(), publicacion: { descripcion: 'uno\r\ndos' } } } });
  escribir(igual, 'descripcion', 'uno\ndos');
  await igual.llega();
  assert.deepEqual([loQueDice(igual, 'descripcion'), igual.panel.sinGuardar(), igual.toasts], ['uno\ndos', false, []]);
  const vacia = await conFichaDemorada({ fichas: { A: { ...fichaA(), publicacion: {} } } });
  escribir(vacia, 'descripcion', 'nueva');
  await vacia.llega();
  assert.deepEqual([loQueDice(vacia, 'descripcion'), vacia.panel.sinGuardar(), vacia.toasts], ['nueva', true, []], 'no había otra: nada que avisar');
  const cerrado = await conFichaDemorada();
  escribir(cerrado, 'descripcion', 'mi texto');
  cerrado.dialogo.cerrar();
  await cerrado.llega();
  assert.deepEqual(cerrado.toasts, [], 'con el panel cerrado no se avisa');
});

await testA('panel (ficha tardía): guardada la descripción antes de que llegue, la ficha vieja no la pisa y el borrador queda con la nueva', async () => {
  const m = await conFichaDemorada();
  escribir(m, 'descripcion', 'nueva');
  await m.panel.accion('descripcion', { descripcion: 'nueva' });
  assert.equal(m.borradores().length, 0, 'todavía no hay ficha');
  await m.llega();
  assert.deepEqual([loQueDice(m, 'descripcion'), m.panel.sinGuardar()], ['nueva', false]);
  assert.deepEqual(m.borradores().map(l => [l.ruta, l.cuerpo.publicacion]), [['/api/registros/A', { titulo: 'Zapas A', descripcion: 'nueva' }]]);
  assert.equal(m.pub.ficha.publicacion.descripcion, 'nueva');
  assert.ok(!m.toasts.some(t => AVISO_FICHA.test(t)));
  // y si encima siguió escribiendo, eso queda, sin guardar
  const sigue = await conFichaDemorada();
  escribir(sigue, 'descripcion', 'nueva');
  await sigue.panel.accion('descripcion', { descripcion: 'nueva' });
  escribir(sigue, 'descripcion', 'nueva y más');
  await sigue.llega();
  assert.deepEqual([loQueDice(sigue, 'descripcion'), sigue.panel.sinGuardar()], ['nueva y más', true]);
});

await testA('panel (ficha tardía): si llega mientras se guarda la descripción, no hay aviso de más y el borrador se actualiza', async () => {
  const m = await conFichaDemorada();
  escribir(m, 'descripcion', 'nueva');
  const soltar = m.retener('MLA2');
  const guardando = m.panel.accion('descripcion', { descripcion: 'nueva' });
  await tick();
  await m.llega();
  assert.equal(loQueDice(m, 'descripcion'), 'nueva');
  assert.deepEqual(m.toasts, []);
  soltar();
  await guardando;
  assert.deepEqual([loQueDice(m, 'descripcion'), m.panel.sinGuardar()], ['nueva', false]);
  assert.equal(m.borradores().at(-1).cuerpo.publicacion.descripcion, 'nueva');
});

await testA('panel (ficha tardía): con el guardado fallido o parcial lo escrito sigue sin guardar y se puede reintentar', async () => {
  for (const cuantos of [3, 1]) {
    const fallan = ['MLA2', 'MLA1', 'MLA3'].slice(0, cuantos);
    const m = await conFichaDemorada({ fallan });
    escribir(m, 'descripcion', 'nueva');
    await m.panel.accion('descripcion', { descripcion: 'nueva' });
    await m.llega();
    assert.deepEqual([loQueDice(m, 'descripcion'), m.panel.sinGuardar()], ['nueva', true], `${cuantos} fallo(s)`);
    fallan.length = 0;
    await m.panel.accion('descripcion', { descripcion: 'nueva' });
    assert.equal(m.panel.sinGuardar(), false, 'el reintento lo resuelve');
  }
});

await testA('panel (ficha que no llega): lo escrito queda, sin guardar hasta que se guarde', async () => {
  const m = montarAvisoSobrePanel({ fichaCaida: true });
  await abrirCon(m, regA, segA());
  escribir(m, 'descripcion', 'a mano');
  assert.equal(m.panel.sinGuardar(), true);
  await m.panel.accion('descripcion', { descripcion: 'a mano' });
  assert.deepEqual([loQueDice(m, 'descripcion'), m.panel.sinGuardar()], ['a mano', false]);
});

await testA('panel (ficha tardía): el guardado de A en vuelo no calla el aviso de la ficha de B', async () => {
  const m = montarAvisoSobrePanel();
  await abrirCon(m, regA, segA());
  const soltarA = m.retener('MLA2'), soltarB = m.retener('ficha:B');
  const deA = m.panel.accion('descripcion', { descripcion: 'de A' });
  await tick();
  await m.panel.abrir(regB);
  escribir(m, 'descripcion', 'texto para B');
  soltarB();
  await tick();
  assert.match(m.toasts.at(-1), AVISO_FICHA);
  soltarA();
  await deA;
  assert.deepEqual([loQueDice(m, 'descripcion'), m.panel.sinGuardar()], ['texto para B', true]);
  assert.doesNotMatch(m.toasts.at(-1), DESPUES, 'lo de B no se confunde con lo guardado en A');
});

const SEGUIDO = { stock: ['9', '95'], descripcion: ['primera', 'primera y sigo'] };
const datosDe = (campo, valor) => ({ [campo]: campo === 'stock' ? Number(valor) : valor });
for (const [campo, [mandado, seguido]] of Object.entries(SEGUIDO)) {
  /** Manda `mandado`, y mientras se guarda deja el campo en `despues`. */
  const guardarEscribiendo = async (m, despues) => {
    escribir(m, campo, mandado);
    const soltar = m.retener('MLA1');
    const guardando = m.panel.accion(campo, datosDe(campo, mandado));
    await tick();
    escribir(m, campo, despues);
    soltar();
    await guardando;
  };

  await testA(`panel: lo que se sigue escribiendo en ${campo} mientras se guarda no se reemplaza y queda sin guardar`, async () => {
    const casos = [['varios talles', () => ({}), segA], ['una sola', () => ({ fichas: { A: unaA(), B: fichaB() } }), segUnaA]];
    for (const [caso, opciones, seg] of casos) {
      const m = montarAvisoSobrePanel(opciones());
      await abrirCon(m, regA, seg());
      await guardarEscribiendo(m, seguido);
      assert.equal(loQueDice(m, campo), seguido, caso);
      assert.equal(m.panel.sinGuardar(), true, caso);
      assert.match(m.toasts.at(-1), DESPUES, caso);
      assert.equal(await m.tocarB(), false, caso);
      if (campo === 'descripcion') assert.equal(m.borradores().at(-1).cuerpo.publicacion.descripcion, mandado, 'el borrador queda con lo que se guardó');
      // lo guardado es lo que se mandó; y guardar lo nuevo también lo resuelve
      escribir(m, campo, mandado);
      assert.equal(m.panel.sinGuardar(), false, `${caso}: lo guardado es lo que se mandó`);
      escribir(m, campo, seguido);
      await m.panel.accion(campo, datosDe(campo, seguido));
      assert.deepEqual([loQueDice(m, campo), m.panel.sinGuardar()], [seguido, false], caso);
      assert.doesNotMatch(m.toasts.at(-1), DESPUES, caso);
    }
  });

  await testA(`panel: seguir escribiendo en ${campo} con guardado parcial o fallido deja lo escrito, sin guardar`, async () => {
    for (const fallan of [['MLA2'], ['MLA1', 'MLA2', 'MLA3']]) {
      const m = montarAvisoSobrePanel({ fallan });
      await abrirCon(m, regA, segA());
      await guardarEscribiendo(m, seguido);
      assert.deepEqual([loQueDice(m, campo), m.panel.sinGuardar()], [seguido, true], `${fallan.length} fallo(s)`);
      assert.match(m.toasts.at(-1), /No se pudo/);
    }
  });

  await testA(`panel: volver al valor de antes en ${campo} mientras se guarda el nuevo queda sin guardar`, async () => {
    const m = montarAvisoSobrePanel();
    await abrirCon(m, regA, segA());
    const antes = loQueDice(m, campo);
    await guardarEscribiendo(m, antes);
    assert.deepEqual([loQueDice(m, campo), m.panel.sinGuardar()], [antes, true]);
  });

  await testA(`panel: reabrir la misma publicación con ${campo} guardándose muestra lo guardado, salvo que se haya escrito de nuevo`, async () => {
    for (const tocado of [false, true]) {
      const m = montarAvisoSobrePanel();
      await abrirCon(m, regA, segA());
      escribir(m, campo, mandado);
      const soltar = m.retener('MLA1');
      const guardando = m.panel.accion(campo, datosDe(campo, mandado));
      await tick();
      const soltarFicha = m.retener('ficha:A');
      await m.panel.abrir(regA);
      if (tocado) escribir(m, campo, seguido);
      soltar();
      await guardando;
      soltarFicha();
      await tick();
      assert.deepEqual([loQueDice(m, campo), m.panel.sinGuardar()], [tocado ? seguido : mandado, tocado], tocado ? 'tocado' : 'sin tocar');
    }
  });
}

await testA('panel: si la respuesta trae otro valor, se muestra cuando no se tocó el campo; si se siguió escribiendo, queda lo escrito', async () => {
  const responde = accion => accion === 'stock' ? { estado: 'activa', precio: 1000, cantidad: 7 }
    : accion === 'descripcion' ? { descripcion: 'limpia' } : null;
  for (const [campo, mandado, vuelve] of [['stock', '9', '7'], ['descripcion', 'sucia', 'limpia']]) {
    const quieto = montarAvisoSobrePanel({ responde });
    await abrirCon(quieto, regA, segA());
    escribir(quieto, campo, mandado);
    await quieto.panel.accion(campo, datosDe(campo, mandado));
    assert.deepEqual([loQueDice(quieto, campo), quieto.panel.sinGuardar()], [vuelve, false], campo);
    const m = montarAvisoSobrePanel({ responde });
    await abrirCon(m, regA, segA());
    escribir(m, campo, mandado);
    const soltar = m.retener('MLA1');
    const guardando = m.panel.accion(campo, datosDe(campo, mandado));
    await tick();
    escribir(m, campo, '33');
    soltar();
    await guardando;
    assert.deepEqual([loQueDice(m, campo), m.panel.sinGuardar()], ['33', true], campo);
    assert.match(m.toasts.at(-1), DESPUES);
    escribir(m, campo, vuelve);
    assert.equal(m.panel.sinGuardar(), false, `${campo}: lo guardado es lo que contestó MercadoLibre`);
  }
});

await testA('panel: el cartel vive adentro mientras el panel está abierto (todos los avisos se ven) y vuelve a su lugar al cerrarlo', async () => {
  const m = montarAvisoSobrePanel();
  assert.strictEqual(m.cartel.parentNode, m.pagina);
  await abrirCon(m, regA, segA());
  assert.strictEqual(m.cartel.parentNode, m.dialogo, 'ya al abrir: uno que estaba a la vista tampoco queda tapado');
  const soltar = m.retener('MLA1');
  const cambio = m.panel.accion('pausar');
  await tick();
  await m.panel.accion('stock', { stock: 2 });              // "Esperá a que termine el cambio anterior."
  soltar();
  await cambio;                                             // "Publicación pausada…"
  await m.abrir('no-esta');                                 // "No encontré esa publicación…"
  await m.panel.pedirCambio('precio', { precio: 6 });       // el pedido de confirmar
  assert.equal(m.donde.length, 4);
  assert.ok(m.donde.every(d => d === m.dialogo), 'cada aviso salió adentro del panel');
  m.dialogo.cerrar();
  assert.strictEqual(m.cartel.parentNode, m.pagina);
  await m.abrir('no-esta');
  assert.strictEqual(m.donde.at(-1), m.pagina, 'cerrado, los avisos salen en la página');
  await abrirCon(m, regB);
  assert.strictEqual(m.cartel.parentNode, m.dialogo);
  m.dialogo.close();
  await m.panel.abrir(regA);                                // se reabre en el acto
  assert.strictEqual(m.cartel.parentNode, m.dialogo, 'queda adentro del panel abierto');
  m.dialogo.cerrar();
  assert.strictEqual(m.cartel.parentNode, m.pagina, 'ni lo deja atrapado después');
});

await testA('panel: un cambio en marcha bloquea los botones del panel pero no el «Deshacer» del cartel', async () => {
  const m = montarPanel({ fichas: { A: fichaA() } });
  m.botones.push({ id: 'toast-accion', disabled: false });
  await abrirCon(m, regA, segA());
  const soltar = m.retener('MLA1');
  const cambio = m.panel.accion('pausar');
  await tick();
  assert.deepEqual(m.botones.map(b => b.disabled), [true, true, true, false]);
  soltar();
  await cambio;
});

/* ---------- panel: la lista de preguntas que llega tarde (GET /api/preguntas) ---------- */

const FECHA_PREGUNTA = '2026-12-01T10:00:00Z';
const preguntasDeML = () => [
  { id: 'qa1', registroId: 'A', texto: '¿Tenés el 41?', fecha: FECHA_PREGUNTA },
  { id: 'qa2', registroId: 'A', texto: '¿Hacés envíos?', fecha: FECHA_PREGUNTA },
  { id: 'qb1', registroId: 'B', texto: '¿Cuántas RPM tiene?', fecha: FECHA_PREGUNTA }
];
/** El panel real con las preguntas demoradas: cada pedido a /api/preguntas queda esperando hasta que el test lo suelta. */
function conPreguntasDemoradas() {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, preguntas: preguntasDeML() });
  m.retenerPreguntas();
  m.historialVista.seguimiento.B = { mlId: 'MLB1', estado: 'activa', precio: 777, disponibles: 2 };
  return m;
}
const idsDePreguntas = m => m.pub.preguntas.map(q => q.id);
const cargandoPreguntas = m => !m.$('pub-preguntas-cargando').hidden;

const CAMBIOS_DE_PUBLICACION = [
  ['cerró A y abrió B', m => m.$('pub').cerrar()],
  ['pasó de A a B sin cerrar (tocar un aviso de otra publicación)', () => {}]
];
for (const [como, cambio] of CAMBIOS_DE_PUBLICACION) {
  for (const llegaPrimero of ['la de A', 'la de B']) {
    await testA(`panel (preguntas tardías): ${como} antes de que lleguen las de A: las de A no aparecen en B (llega primero ${llegaPrimero})`, async () => {
      const m = conPreguntasDemoradas();
      const abriendoA = m.panel.abrir(regA);
      await tick();
      cambio(m);
      const abriendoB = m.panel.abrir(regB);
      await tick();
      assert.equal(m.pub.reg.id, 'B');
      assert.equal(m.preguntasEnVuelo.length, 2, 'salió un pedido por cada apertura');
      const [deA, deB] = m.preguntasEnVuelo;
      if (llegaPrimero === 'la de A') {
        deA.llega();
        await tick();
        assert.deepEqual([m.dibujadas, idsDePreguntas(m), cargandoPreguntas(m)], [[], [], true], 'lo de A ni se dibuja ni da por cargado lo de B');
        deB.llega();
      } else {
        deB.llega();
        await tick();
        assert.deepEqual([m.dibujadas, idsDePreguntas(m)], [[['qb1']], ['qb1']]);
        deA.llega();
      }
      await Promise.all([abriendoA, abriendoB]);
      assert.deepEqual([m.dibujadas, idsDePreguntas(m), cargandoPreguntas(m), m.toasts], [[['qb1']], ['qb1'], false, []], 'B queda con solo las suyas, dibujadas una vez');
    });
  }
}

await testA('panel (preguntas tardías): el pedido de A que falla cuando ya está B no vacía la lista de B ni avisa', async () => {
  const m = conPreguntasDemoradas();
  const abriendoA = m.panel.abrir(regA);
  await tick();
  m.$('pub').cerrar();
  const abriendoB = m.panel.abrir(regB);
  await tick();
  m.preguntasEnVuelo[1].llega();
  await abriendoB;
  m.preguntasEnVuelo[0].cae('sin red');
  await abriendoA;
  assert.deepEqual([m.dibujadas, idsDePreguntas(m), cargandoPreguntas(m), m.toasts], [[['qb1']], ['qb1'], false, []]);
});

await testA('panel (preguntas tardías): con el panel cerrado, la respuesta (o el error) que llega no dibuja ni avisa', async () => {
  for (const resultado of ['llega', 'cae']) {
    const m = conPreguntasDemoradas();
    const abriendo = m.panel.abrir(regA);
    await tick();
    m.$('pub').cerrar();
    m.preguntasEnVuelo[0][resultado]('sin red');
    await abriendo;
    assert.deepEqual([m.dibujadas, m.pub.preguntas, m.toasts], [[], [], []], resultado);
  }
});

await testA('panel (preguntas): el caso normal sigue igual: la abierta muestra solo las suyas, se recargan al tocar un aviso y un error se avisa', async () => {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, preguntas: preguntasDeML() });
  await abrirCon(m, regA, segA());
  assert.deepEqual([m.dibujadas, idsDePreguntas(m), cargandoPreguntas(m), m.toasts], [[['qa1', 'qa2']], ['qa1', 'qa2'], false, []]);
  // entra una pregunta nueva y se recarga solo eso, con el panel abierto en la misma publicación
  m.servidor.preguntas.push({ id: 'qa3', registroId: 'A', texto: '¿Viene en negro?', fecha: FECHA_PREGUNTA });
  await m.panel.cargarPreguntasDe('A');
  assert.deepEqual([m.dibujadas.at(-1), idsDePreguntas(m)], [['qa1', 'qa2', 'qa3'], ['qa1', 'qa2', 'qa3']]);
  // abierta la B, trae solo las suyas
  await abrirCon(m, regB);
  assert.deepEqual([m.dibujadas.at(-1), idsDePreguntas(m), cargandoPreguntas(m)], [['qb1'], ['qb1'], false]);
  // y un error del pedido de la que está abierta sí se avisa, y la lista queda vacía
  m.retenerPreguntas();
  const recargando = m.panel.cargarPreguntasDe('B');
  await tick();
  assert.equal(cargandoPreguntas(m), true);
  m.preguntasEnVuelo[0].cae('sin red');
  await recargando;
  assert.deepEqual([m.dibujadas.at(-1), idsDePreguntas(m), cargandoPreguntas(m), m.toasts], [[], [], false, ['No se pudieron traer las preguntas: sin red']]);
});

/* ---------- panel: contestar una pregunta mientras el panel cambia de publicación ---------- */

const segConPreguntas = (extra = {}) => ({ ...segA(), preguntas: 2, ...extra });
const segBConPreguntas = () => ({ mlId: 'MLB1', estado: 'activa', precio: 777, disponibles: 2, preguntas: 1 });
const vecesQueSeDibujoElHistorial = m => m.llamadas.filter(l => l.ruta === 'dibujarHistorial').length;
/** Lo que hace el botón «Enviar»: manda la respuesta (acá, una puerta que el test abre cuando quiere) y, cuando MercadoLibre la acepta, avisa al panel. */
function contestando(m, q) {
  let abrir; const puerta = new Promise(r => { abrir = r; });
  const enviando = (async () => { await puerta; m.panel.preguntaRespondida(q); })();
  return { llega: async () => { abrir(); await enviando; } };
}

await testA('panel (responder): con la misma publicación abierta, baja su contador, saca la pregunta de la lista y la vuelve a dibujar', async () => {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, preguntas: preguntasDeML() });
  const seg = segConPreguntas();
  await abrirCon(m, regA, seg);
  assert.deepEqual(idsDePreguntas(m), ['qa1', 'qa2']);
  const antes = vecesQueSeDibujoElHistorial(m);
  m.panel.preguntaRespondida(m.pub.preguntas[0]);
  assert.equal(m.historialVista.seguimiento.A.preguntas, 1);
  assert.strictEqual(m.pub.seg, seg, 'el panel y el historial siguen compartiendo el mismo seguimiento');
  assert.deepEqual([idsDePreguntas(m), m.dibujadas.at(-1)], [['qa2'], ['qa2']]);
  assert.equal(vecesQueSeDibujoElHistorial(m), antes + 1, 'el historial se repinta con el contador nuevo');
});

for (const [como, cambio] of [
  ['cerró A y abrió B', m => { m.$('pub').cerrar(); return m.panel.abrir(regB); }],
  ['pasó de A a B sin cerrar (tocó un aviso de otra publicación)', m => m.panel.abrir(regB)]
]) {
  await testA(`panel (responder): ${como} mientras se enviaba la respuesta: el descuento es de A y B queda como estaba`, async () => {
    const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, preguntas: preguntasDeML() });
    const segB = m.historialVista.seguimiento.B = segBConPreguntas();
    await abrirCon(m, regA, segConPreguntas());
    const envio = contestando(m, m.pub.preguntas[0]);   // se contesta la qa1 de A…
    await cambio(m);                                    // …y antes de que MercadoLibre responda, el panel pasa a B
    await tick();
    assert.strictEqual(m.pub.seg, segB);
    const listaB = m.pub.preguntas;
    const dibujadasAntes = m.dibujadas.length;
    const historialAntes = vecesQueSeDibujoElHistorial(m);
    assert.deepEqual(idsDePreguntas(m), ['qb1']);
    await envio.llega();
    assert.equal(m.historialVista.seguimiento.A.preguntas, 1, 'A pasó de 2 a 1');
    assert.equal(m.historialVista.seguimiento.B.preguntas, 1, 'B no pierde una pregunta que no era suya');
    assert.strictEqual(m.pub.seg, segB);
    assert.strictEqual(m.pub.preguntas, listaB, 'la lista de B no se vuelve a armar');
    assert.deepEqual(idsDePreguntas(m), ['qb1']);
    assert.equal(m.dibujadas.length, dibujadasAntes, 'no se repinta la lista de B con lo de A');
    assert.equal(vecesQueSeDibujoElHistorial(m), historialAntes + 1, 'el historial sí se repinta (el contador de A bajó)');
  });
}

await testA('panel (responder): con el panel cerrado igual baja el contador de la contestada, y no dibuja ninguna lista', async () => {
  const m = montarPanel({ fichas: { A: fichaA() }, preguntas: preguntasDeML() });
  await abrirCon(m, regA, segConPreguntas());
  const envio = contestando(m, m.pub.preguntas[1]);
  m.$('pub').cerrar();
  const dibujadasAntes = m.dibujadas.length;
  const historialAntes = vecesQueSeDibujoElHistorial(m);
  await envio.llega();
  assert.equal(m.historialVista.seguimiento.A.preguntas, 1);
  assert.equal(m.dibujadas.length, dibujadasAntes, 'nada que dibujar: el panel no está');
  assert.equal(vecesQueSeDibujoElHistorial(m), historialAntes + 1);
});

await testA('panel (responder): si se cerró y se volvió a abrir A mientras se enviaba, sigue siendo la misma y se actualiza', async () => {
  const m = montarPanel({ fichas: { A: fichaA() }, preguntas: preguntasDeML() });
  await abrirCon(m, regA, segConPreguntas());
  const envio = contestando(m, m.pub.preguntas[0]);
  m.$('pub').cerrar();
  await m.panel.abrir(regA);
  await tick();
  await envio.llega();
  assert.equal(m.historialVista.seguimiento.A.preguntas, 1);
  assert.deepEqual(idsDePreguntas(m), ['qa2']);
});

await testA('panel (responder): el contador no baja de 0, y una publicación sin seguimiento no rompe ni repinta el historial', async () => {
  const m = montarPanel({ fichas: { A: fichaA(), B: fichaB() }, preguntas: preguntasDeML() });
  await abrirCon(m, regA, segConPreguntas({ preguntas: 0 }));
  m.panel.preguntaRespondida(m.pub.preguntas[0]);
  assert.equal(m.historialVista.seguimiento.A.preguntas, 0);
  await abrirCon(m, regB);                                   // B no tiene seguimiento
  assert.equal(m.pub.seg, null);
  const historialAntes = vecesQueSeDibujoElHistorial(m);
  m.panel.preguntaRespondida(m.pub.preguntas[0]);
  assert.deepEqual([idsDePreguntas(m), m.dibujadas.at(-1)], [[], []]);
  assert.equal(vecesQueSeDibujoElHistorial(m), historialAntes, 'sin seguimiento no hay contador que repintar');
});

await testA('panel (responder): si el historial se recargó con el panel abierto, baja el del historial y también la copia que tiene el panel', async () => {
  const m = montarPanel({ fichas: { A: fichaA() }, preguntas: preguntasDeML() });
  const copiaDelPanel = segConPreguntas();
  await abrirCon(m, regA, copiaDelPanel);
  const delHistorial = segConPreguntas();
  m.historialVista.seguimiento = { A: delHistorial };         // como hace cargarSeguimiento: reemplaza todo el objeto
  m.panel.preguntaRespondida(m.pub.preguntas[0]);
  assert.deepEqual([delHistorial.preguntas, copiaDelPanel.preguntas], [1, 1]);
  assert.strictEqual(m.pub.seg, copiaDelPanel);
});

test('responder una pregunta pasa por panel.js (el código que se prueba): app.js no toca el contador ni la lista por su cuenta', () => {
  assert.match(fuenteApp, /panel\.preguntaRespondida\(q\)/, 'el botón «Enviar» avisa al panel');
  assert.doesNotMatch(fuenteApp, /pub\.seg\.preguntas/, 'no descuenta de la publicación abierta');
  assert.doesNotMatch(fuenteApp, /pub\.preguntas\s*=/, 'no arma la lista del panel');
});

test('las preguntas del panel se traen desde panel.js (el código que se prueba) y app.js solo las dibuja', () => {
  assert.doesNotMatch(fuenteApp, /function cargarPreguntasDe/, 'app.js no tiene su propia copia');
  assert.doesNotMatch(fuenteApp, /api\('\/api\/preguntas'\)/);
  assert.match(fuenteApp, /crearPanelPublicacion\(\{[\s\S]*?dibujarHistorial, dibujarPreguntas,/, 'el panel recibe cómo dibujar la lista');
  assert.match(fuenteApp, /cargarPreguntasDe: panel\.cargarPreguntasDe/, 'tocar un aviso recarga con la del panel');
});

test('el panel de la publicación se abre solo desde panel.js, y al cartel lo mueve solo cartel.js', () => {
  for (const f of ['app.js', 'avisos.js', 'ventas.js', 'importar.js', 'editor.js']) {
    assert.doesNotMatch(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), /\$\('pub'\)\.(showModal|show)\(|append\(cartel\)/, f);
  }
});

test('el cartel adentro del panel no captura toques (el segundo toque llega al botón de abajo) salvo en «Deshacer»', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /^dialog \.toast \{ pointer-events: none; \}/m);
  assert.match(css, /^dialog \.toast button \{ pointer-events: auto; \}/m);
});

/* ---------- publicar dos veces lo mismo (se cortó la respuesta) ---------- */

/** El Worker con MercadoLibre simulado; `alCrear(item)` decide qué contesta cada POST /items y `creaIgual`, si además la crea. */
async function publicadorFalso(correr) {
  const { default: worker } = await import('./worker.js');
  const creados = [];
  const control = { alCrear: null, creaIgual: false };
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const ruta = String(url).replace('https://api.mercadolibre.com', '');
    const r = (status, cuerpo) => new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json' } });
    if (ruta === '/users/me') return r(200, { id: 1, nickname: 'prueba', tags: ['user_product_seller'] });
    if (ruta.startsWith('/categories/')) return r(200, []);
    if (ruta === '/items/validate') return r(200, {});
    if (ruta === '/items') {
      const raro = await control.alCrear?.(JSON.parse(init.body));
      if (!raro || control.creaIgual) creados.push(JSON.parse(init.body));
      if (raro === 'corte') throw new TypeError('fetch failed');
      if (raro) return r(raro.status, raro.cuerpo);
      return r(201, { id: `MLA77700${creados.length}`, permalink: `https://articulo.mercadolibre.com.ar/MLA-77700${creados.length}`, status: 'active' });
    }
    if (ruta.endsWith('/description')) return r(201, {});
    return r(404, { message: `ruta no simulada: ${ruta}` });
  };
  try {
    const kv = fakeKV();
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 1, vence: Date.now() + 3600e3 }));
    const env = { KV: kv, APP_SECRET: 'secreto' };
    const llamar = async (ruta, cuerpo, ctx) => {
      const res = await worker.fetch(new Request(`https://w.test${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo),
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), env, ctx);
      return { status: res.status, ...(await res.json()) };
    };
    const cuerpo = ({ registro, talles, ...extra } = {}) => ({ registro, fotos: [{ id: 'p1' }], publicacion: { titulo: 'Remera lisa', categoria: 'MLA5232', precio: 15000,
      condicion: 'usado', cantidad: 1, tipoPublicacion: 'gold_special', envio: 'retiro', descripcion: 'Nueva', atributos: [], talles, ...extra } });
    // Como la app: tocar Publicar revisa y, si está bien, confirma.
    const publicarComoLaApp = async (c, ctx) => { await llamar('/api/revisar', c); return llamar('/api/publicar', c, ctx); };
    await correr({ llamar, publicarComoLaApp, cuerpo, creados, control, kv });
  } finally {
    globalThis.fetch = fetchOriginal;
  }
}

await testA('Worker: se pierde la respuesta y se publica otra vez: no se crea nada repetido y dice que ya había salido', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, kv }) => {
  const talles = [{ color: 'Rojo' }, { color: 'Azul' }, { color: 'Negro' }];
  const primera = await publicarComoLaApp(cuerpo({ registro: 'reg-1', talles }));   // sale, y la respuesta no llega a la app
  assert.equal(creados.length, 3);
  const segunda = await publicarComoLaApp(cuerpo({ registro: 'reg-1', talles }));
  assert.equal(segunda.status, 200);
  assert.equal(creados.length, 3, 'siguen siendo 3, no 6');
  assert.deepEqual(segunda.items.map(i => i.id), primera.items.map(i => i.id));
  assert.ok(segunda.items.every(i => i.yaHabiaSalido));
  assert.ok(primera.items.every(i => !i.yaHabiaSalido));
  const marcas = kv.escrituras.filter(e => e.k.startsWith('publicado:'));
  assert.equal(marcas.length, 3);
  assert.ok(marcas.every(e => e.ttl === 86400), 'dura un día, como el intento');

  // una sola publicación, sin talles
  const una = await publicarComoLaApp(cuerpo({ registro: 'reg-2' }));
  const otraVez = await publicarComoLaApp(cuerpo({ registro: 'reg-2' }));
  assert.equal(creados.length, 4);
  assert.equal(otraVez.id, una.id);
  assert.equal(otraVez.yaHabiaSalido, true);
}));

await testA('Worker: publicar a propósito algo idéntico sigue andando (otro registro, o «publicar igual»)', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados }) => {
  await publicarComoLaApp(cuerpo({ registro: 'reg-1' }));
  const copia = await publicarComoLaApp(cuerpo({ registro: 'reg-copia' }));   // «Otra igual» es otro registro
  assert.equal(creados.length, 2);
  assert.equal(copia.yaHabiaSalido, undefined);
  const cambiada = await publicarComoLaApp({ ...cuerpo({ registro: 'reg-1', precio: 16000 }), publicarIgual: true });
  assert.equal(creados.length, 3);
  assert.equal(cambiada.yaHabiaSalido, undefined);
}));

await testA('Worker: corregir un dato después de un corte no crea una segunda sin pedirlo', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control }) => {
  // salió y la app nunca se enteró: ni el precio ni la descripción cambiados alcanzan para repetirla
  await publicarComoLaApp(cuerpo({ registro: 'reg-1' }));
  for (const cambio of [{ precio: 16000 }, { descripcion: 'Nueva, sin uso' }]) {
    const r = await publicarComoLaApp(cuerpo({ registro: 'reg-1', ...cambio }));
    assert.deepEqual([r.status, r.enDuda], [423, true], JSON.stringify(cambio));
  }
  assert.equal(creados.length, 1);
  // quedó en duda (la creó y no confirmó): lo mismo
  control.creaIgual = true;
  control.alCrear = () => 'corte';
  await publicarComoLaApp(cuerpo({ registro: 'reg-2' }));
  control.alCrear = null;
  assert.equal((await publicarComoLaApp(cuerpo({ registro: 'reg-2', precio: 16000 }))).enDuda, true);
  assert.equal(creados.length, 2);
  // con variantes: ninguna de las que ya intentaron salir (ni cambiando la mayúscula); una nueva sí
  control.creaIgual = false;
  control.alCrear = it => (it.attributes.some(a => a.value_name === 'Azul') ? 'corte' : null);
  await publicarComoLaApp(cuerpo({ registro: 'reg-3', talles: [{ color: 'Rojo' }, { color: 'Azul' }] }));
  control.alCrear = null;
  assert.equal(creados.length, 3);
  const r = await publicarComoLaApp(cuerpo({ registro: 'reg-3', precio: 16000, talles: [{ color: 'rojo' }, { color: 'azul' }, { color: 'Negro' }] }));
  assert.deepEqual(r.items.map(i => i.color), ['Negro']);
  assert.deepEqual(r.fallaron.map(f => [f.color, f.enDuda]), [['rojo', true], ['azul', true]]);
  assert.equal(creados.length, 4);
}));

await testA('Worker: después de un rechazo (4xx) se corrige y se publica sin pedir «publicar igual»', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control }) => {
  for (const talles of [undefined, [{ color: 'Rojo' }, { color: 'Azul' }]]) {
    const registro = talles ? 'reg-v' : 'reg-u';
    control.alCrear = () => ({ status: 400, cuerpo: { message: 'precio muy bajo' } });
    await publicarComoLaApp(cuerpo({ registro, talles }));
    control.alCrear = null;
    assert.equal((await publicarComoLaApp(cuerpo({ registro, talles, precio: 16000 }))).status, 200, registro);
  }
  assert.equal(creados.length, 3);
}));

await testA('Worker: si la publicación sin talles quedó en duda, agregarle talles tampoco crea nada sin pedirlo', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control }) => {
  control.creaIgual = true;
  control.alCrear = () => 'corte';
  await publicarComoLaApp(cuerpo({ registro: 'reg-1' }));
  control.alCrear = null;
  const talles = [{ color: 'Rojo' }, { color: 'Azul' }];
  const r = await publicarComoLaApp(cuerpo({ registro: 'reg-1', talles }));
  assert.deepEqual([r.status, r.enDuda, creados.length], [502, true, 1]);
  assert.equal((await publicarComoLaApp({ ...cuerpo({ registro: 'reg-1', talles }), publicarIgual: true })).status, 200);
  assert.equal(creados.length, 3);
  // después de un rechazo (4xx) no queda nada en duda: con talles sale como siempre
  control.creaIgual = false;
  control.alCrear = () => ({ status: 400, cuerpo: { message: 'precio muy bajo' } });
  await publicarComoLaApp(cuerpo({ registro: 'reg-2' }));
  control.alCrear = null;
  assert.equal((await publicarComoLaApp(cuerpo({ registro: 'reg-2', talles }))).status, 200);
  assert.equal(creados.length, 5);
}));

await testA('Worker: si se cortó a la mitad, el reintento devuelve las que salieron y la que quedó en duda no se crea sin pedirlo', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control }) => {
  const talles = [{ color: 'Rojo' }, { color: 'Azul' }];
  const esAzul = it => it.attributes.some(a => a.value_name === 'Azul');
  control.alCrear = it => (esAzul(it) ? 'corte' : null);
  let r = await publicarComoLaApp(cuerpo({ registro: 'reg-1', talles }));
  assert.equal(r.status, 200);
  assert.deepEqual(r.fallaron.map(f => [f.color, f.incierto]), [['Azul', true]]);
  control.alCrear = null;
  r = await publicarComoLaApp(cuerpo({ registro: 'reg-1', talles }));
  assert.equal(creados.length, 1);
  assert.deepEqual(r.items.map(i => !!i.yaHabiaSalido), [true]);
  assert.deepEqual(r.fallaron.map(f => [f.color, f.incierto, f.enDuda]), [['Azul', true, true]]);
  // «publicar igual»: crea solo la que faltaba; la que ya tiene id no se repite ni así
  r = await publicarComoLaApp({ ...cuerpo({ registro: 'reg-1', talles }), publicarIgual: true });
  assert.equal(creados.length, 2);
  assert.deepEqual(r.items.map(i => !!i.yaHabiaSalido), [true, false]);
}));

await testA('Worker: pasada la hora, la que ya salió se sigue reconociendo y «publicar igual» no la repite', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control, kv }) => {
  const c = cuerpo({ registro: 'reg-1', talles: [{ color: 'Rojo' }, { color: 'Azul' }] });
  control.alCrear = it => (it.attributes.some(a => a.value_name === 'Azul') ? 'corte' : null);
  await publicarComoLaApp(c);   // sale Rojo, Azul queda en duda y la respuesta no llega a la app
  control.alCrear = null;
  // pasa una hora larga: vence en el KV todo lo que se escribió para durar eso o menos
  for (const { k, ttl } of kv.escrituras) if (ttl <= 3700) await kv.delete(k);
  const r = await publicarComoLaApp(c);
  assert.equal(r.status, 200, 'no quedan todas en duda');
  assert.deepEqual(r.items.map(i => [i.color, i.yaHabiaSalido]), [['Rojo', true]]);
  assert.deepEqual(r.fallaron.map(f => [f.color, f.enDuda]), [['Azul', true]]);
  await publicarComoLaApp({ ...c, publicarIgual: true });
  assert.equal(creados.length, 2, 'una de cada una');
}));

await testA('Worker: dice `incierto` solo cuando no se sabe si MercadoLibre creó la publicación',() => publicadorFalso(async ({ publicarComoLaApp, cuerpo, control }) => {
  const casos = [
    ['rechazo 400', { status: 400, cuerpo: { message: 'ML dijo que no' } }, undefined],
    ['error 500 de ML', { status: 500, cuerpo: { message: 'internal error' } }, true],
    ['se cortó la conexión con ML', 'corte', true],
    ['408: se venció la espera', { status: 408, cuerpo: { message: 'timeout' } }, true],
    ['contestó bien pero sin id', { status: 201, cuerpo: {} }, true]
  ];
  for (const [i, [nombre, respuesta, incierto]] of casos.entries()) {
    control.alCrear = () => respuesta;
    for (const talles of [undefined, [{ color: 'Rojo' }]]) {
      const r = await publicarComoLaApp(cuerpo({ registro: `reg-${i}-${talles ? 'v' : 'u'}`, talles }));
      assert.ok(r.status >= 400, nombre);
      assert.equal(r.incierto, incierto, `${nombre}${talles ? ' (con variante)' : ''}`);
    }
  }
}));

await testA('Worker: si el KV falla al anotar, la publicación creada igual se informa como creada', () => publicadorFalso(async ({ llamar, cuerpo, creados, kv }) => {
  const c = cuerpo({ registro: 'reg-1' });
  await llamar('/api/revisar', c);
  const put = kv.put.bind(kv);
  kv.put = async (k, ...resto) => { if (k.startsWith('publicado:')) throw new Error('KV PUT failed: 429'); return put(k, ...resto); };
  const r = await llamar('/api/publicar', c);
  assert.equal(r.status, 200);
  assert.equal(r.id, 'MLA777001');
  assert.equal(creados.length, 1);
  assert.equal((await llamar('/api/publicar', c)).status, 412, 'la revisión se gastó igual');
  // y aunque no quedó anotado lo que salió, la marca del intento alcanza para no repetirla
  await llamar('/api/revisar', c);
  assert.equal((await llamar('/api/publicar', c)).enDuda, true);
  assert.equal(creados.length, 1);
}));

await testA('Worker: MercadoLibre la crea y no confirma (corte, 500, 504, 408, sin id): reintentar no la repite', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control, kv }) => {
  control.creaIgual = true;
  const casos = ['corte', { status: 500, cuerpo: { message: 'x' } }, { status: 504, cuerpo: { message: 'x' } }, { status: 408, cuerpo: { message: 'x' } }, { status: 201, cuerpo: {} }];
  for (const [i, respuesta] of casos.entries()) {
    for (const talles of [undefined, [{ color: 'Rojo' }, { color: 'Azul' }, { color: 'Negro' }]]) {
      const c = cuerpo({ registro: `reg-${i}-${talles ? 'v' : 'u'}`, talles });
      const antes = creados.length;
      const cuantas = talles ? 3 : 1;
      control.alCrear = () => respuesta;
      const primera = await publicarComoLaApp(c);
      assert.deepEqual([primera.incierto, !!primera.enDuda], [true, false]);
      control.alCrear = null;   // MercadoLibre ya anda
      for (let vez = 0; vez < 2; vez++) {
        const otra = await publicarComoLaApp(c);
        assert.deepEqual([otra.status >= 400, otra.incierto, otra.enDuda], [true, true, true], JSON.stringify(respuesta));
        assert.doesNotMatch(otra.error, /No salió/);
      }
      assert.equal(creados.length - antes, cuantas, `siguen siendo ${cuantas}`);
    }
  }
  const marcas = kv.escrituras.filter(e => e.k.startsWith('intento:'));
  assert.ok(marcas.length && marcas.every(e => e.ttl === 86400), 'la duda dura un día');
  // la acción explícita: crea una, y solo con `publicarIgual: true`
  const c = cuerpo({ registro: 'reg-0-u' });
  const antes = creados.length;
  assert.equal((await publicarComoLaApp({ ...c, publicarIgual: 'si' })).enDuda, true);
  const r = await publicarComoLaApp({ ...c, publicarIgual: true });
  assert.equal(r.status, 200);
  assert.equal(creados.length, antes + 1);
}));

await testA('Worker: reintentar mientras el primer pedido sigue saliendo no crea otra', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control }) => {
  let soltar, llegue;
  const enML = new Promise(r => (llegue = r));
  control.alCrear = () => { llegue(); return new Promise(r => (soltar = () => r(null))); };
  const c = cuerpo({ registro: 'reg-1' });
  const primera = publicarComoLaApp(c);
  await enML;
  control.alCrear = null;
  const segunda = await publicarComoLaApp(c);
  assert.deepEqual([segunda.status, segunda.enDuda], [423, true]);
  assert.equal(creados.length, 0);
  soltar();
  assert.equal((await primera).status, 200);
  const tercera = await publicarComoLaApp(c);
  assert.equal(tercera.yaHabiaSalido, true, 'cuando terminó, muestra la que salió');
  assert.equal(creados.length, 1);
}));

await testA('Worker: con variantes, el reintento mientras salen no crea ninguna y después muestra las tres', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control }) => {
  let soltar, llegue;
  const enML = new Promise(r => (llegue = r));
  control.alCrear = () => { llegue(); return new Promise(r => (soltar = () => r(null))); };   // se frena en la primera
  const c = cuerpo({ registro: 'reg-1', talles: [{ color: 'Rojo' }, { color: 'Azul' }, { color: 'Negro' }] });
  const primera = publicarComoLaApp(c);
  await enML;
  control.alCrear = null;
  const segunda = await publicarComoLaApp(c);
  assert.deepEqual([segunda.status, segunda.enDuda], [502, true]);
  assert.equal(creados.length, 0, 'las otras dos tampoco: ya estaban reservadas');
  soltar();
  assert.equal((await primera).items.length, 3);
  const tercera = await publicarComoLaApp(c);
  assert.deepEqual(tercera.items.map(i => !!i.yaHabiaSalido), [true, true, true]);
  assert.equal(creados.length, 3);
}));

await testA('Worker: un rechazo de MercadoLibre (4xx) no traba el reintento, aunque el KV falle al borrar la marca', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, control, kv }) => {
  const borrar = kv.delete.bind(kv);
  let fallos = 0;
  kv.delete = async k => { if (k.startsWith('intento:') && !fallos++) throw new Error('KV DELETE failed: 429'); return borrar(k); };
  control.alCrear = () => ({ status: 429, cuerpo: { message: 'demasiados pedidos' } });
  const c = cuerpo({ registro: 'reg-1' });
  const no = await publicarComoLaApp(c);
  assert.deepEqual([no.status, no.incierto], [429, undefined]);
  assert.equal(fallos, 3, 'reintentó el borrado que falló (el de la otra marca salió a la primera)');
  control.alCrear = null;
  assert.equal((await publicarComoLaApp(c)).status, 200);
  assert.equal(creados.length, 1);
}));

await testA('Worker: si no puede anotar el intento no manda nada, y lo dice como «no se publicó»', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, kv }) => {
  const put = kv.put.bind(kv);
  kv.put = async (k, ...resto) => { if (k.startsWith('intento:')) throw new Error('KV PUT failed: 429'); return put(k, ...resto); };
  const r = await publicarComoLaApp(cuerpo({ registro: 'reg-1' }));
  assert.deepEqual([r.status, r.incierto], [503, undefined]);
  assert.match(r.error, /no la mandé/);
  assert.equal(creados.length, 0);
}));

await testA('Worker: si entra una sola de las dos marcas, se saca y el reintento no queda en duda', () => publicadorFalso(async ({ publicarComoLaApp, cuerpo, creados, kv }) => {
  const put = kv.put.bind(kv);
  let marcas = 0;
  kv.put = async (k, ...resto) => { if (k.startsWith('intento:') && marcas++ === 1) throw new Error('KV PUT failed: 429'); return put(k, ...resto); };
  const c = cuerpo({ registro: 'reg-1' });
  assert.equal((await publicarComoLaApp(c)).status, 503);
  assert.equal([...kv.datos.keys()].filter(k => k.startsWith('intento:')).length, 0);
  assert.equal((await publicarComoLaApp(c)).status, 200);
  assert.equal(creados.length, 1);
}));

await testA('Worker: publicar sigue aunque el celular corte (waitUntil), y las demás rutas no', () => publicadorFalso(async ({ llamar, cuerpo }) => {
  const pendientes = [];
  const ctx = { waitUntil: p => pendientes.push(p) };
  const c = cuerpo({ registro: 'reg-1' });
  await llamar('/api/revisar', c, ctx);
  assert.equal(pendientes.length, 0);
  await llamar('/api/publicar', c, ctx);
  assert.equal(pendientes.length, 1);
  await llamar('/api/publicar', c, ctx);   // un 412 no queda como excepción suelta
  await Promise.all(pendientes);
}));

test('cartel de confirmar: con una sola fila de talle o color dice el precio y la cantidad de esa fila', () => {
  const pesos = x => `$${x}`;
  const p = { titulo: 'Remera', precio: 15000, cantidad: 1, envio: 'retiro', talles: [{ color: 'Rojo', precio: 1500, cantidad: 3 }] };
  assert.deepEqual(front.loQueSale(p), { precio: 1500, cantidad: 3 });
  assert.equal(front.textoConfirmar(p, { pesos, tipo: 'Clásica', medidas: null }), '"Remera" a $1500, 3 unidades, Clásica. Envío: solo retiro en persona.');
  // una fila sin precio ni cantidad propios, o sin filas: los generales
  for (const talles of [[{ color: 'Rojo' }], []]) assert.deepEqual(front.loQueSale({ ...p, talles }), { precio: 15000, cantidad: 1 });
  // con varias, el encabezado sigue siendo el general y cada una dice lo suyo
  const varias = front.textoConfirmar({ ...p, talles: [{ color: 'Rojo', precio: 1500 }, { color: 'Azul', cantidad: 2 }] }, { pesos, tipo: 'Clásica', medidas: null });
  assert.match(varias, /^"Remera" a \$15000, Clásica\./);
  assert.match(varias, /Rojo \(1 unidad, \$1500\); Azul \(2 unidades\)\.$/);
});

test('cartel de confirmar: app.js usa esa función', () => {
  assert.match(fuenteApp, /\$\('confirmar-texto'\)\.textContent = textoConfirmar\(p, /);
});

test('publicar sin respuesta: la app no dice «No se publicó», y la pantalla de listo avisa lo repetido y lo dudoso', () => {
  assert.equal(front.textoFalloPublicar({ message: 'ML dijo que no' }), 'No se publicó: ML dijo que no');
  const dudoso = front.textoFalloPublicar({ message: 'Failed to fetch', incierto: true });
  assert.match(dudoso, /^No sé si se publicó/);
  assert.doesNotMatch(dudoso, /No se publicó|Failed/);
  assert.equal(front.textoListo({ id: 'MLA1' }), 'Quedó publicada (MLA1).');
  assert.equal(front.textoListo({ id: 'MLA1', repetidas: 1 }), 'Quedó publicada (MLA1). Ya había salido en el intento anterior: no se creó otra. Mirá que esté la descripción.');
  const r = front.textoListo({ items: [{}, {}], repetidas: 2, fallaron: [{ talle: '40', error: 'no' }, { color: 'Azul', error: 'sin respuesta', incierto: true }] });
  assert.match(r, /2 de esas ya habían salido/);
  assert.match(r, /No salieron: 40 \(no\)\. Publicalos aparte\./);
  assert.match(r, /No sé si salieron: Azul \(sin respuesta\)\. Fijate en MercadoLibre antes/);
});

await testA('app.js: api() marca `incierto` cuando no hay respuesta o el 5xx no es del Worker, y la app manda el registro', async () => {
  const fuente = /^async function api\([\s\S]*?^\}/m.exec(fuenteApp)[0];
  const armar = respuesta => new Function('DEMO', 'clave', 'refrescarCuenta', 'window', 'fetch', `${fuente}\nreturn api;`)(
    false, () => 'c', () => {}, { VENDELOYA: { worker: 'https://w.test' } }, async () => respuesta());
  const fallo = async respuesta => armar(respuesta)('/api/publicar', {}).then(() => assert.fail('tenía que fallar'), e => e);
  const json = (status, cuerpo) => () => new Response(JSON.stringify(cuerpo), { status });
  assert.equal((await fallo(() => { throw new TypeError('Failed to fetch'); })).incierto, true);
  assert.equal((await fallo(() => new Response('<html>', { status: 502 }))).incierto, true);
  assert.equal((await fallo(json(500, { error: 'x', incierto: true }))).incierto, true);
  assert.equal((await fallo(json(500, { error: 'x' }))).incierto, false);
  assert.equal((await fallo(json(412, { error: 'sin revisar' }))).incierto, false);
  assert.equal((await fallo(json(423, { error: 'x', incierto: true, enDuda: true }))).enDuda, true);
});

/* ---------- confirmar y pantalla de listo: el código REAL de app.js con un DOM de mentira ---------- */

/** `mostrarListo`, `publicarAhora` y el clic de «confirmar», con `api` contestando lo que diga `respuesta(cuerpo)`. */
function montarPublicar({ respuesta, talles = [], precio = 15000, publicacion = { titulo: 'Remera' }, fotos = [] }) {
  const els = {};
  const $ = id => (els[id] ||= { hidden: false, textContent: '', value: '', href: '', src: '', clics: [], close() {}, addEventListener(_, fn) { this.clics.push(fn); } });
  const log = { pedidos: [], guardado: [], avisos: [], pantallas: [] };
  const estado = { registroId: 'reg-1', fotos: [{ dataUrl: 'data:x' }], estadoReg: 'revisada' };
  const deps = { ...front, $, estado, navigator: {}, pesos: x => `$${x}`, precioActual: () => precio, variantesActuales: () => talles,
    dibujarTalles: () => {}, local: () => {}, esperar: () => {}, pantalla: p => log.pantallas.push(p), leerPublicacion: () => publicacion, fotosParaEnviar: () => fotos,
    api: async (ruta, cuerpo) => { log.pedidos.push({ ruta, ...cuerpo }); return respuesta(cuerpo, ruta); },
    guardar: async x => log.guardado.push(x),
    avisos: (el, tipo, titulo, lista, accion) => { el.hidden = false; log.avisos.push({ titulo, accion }); } };
  const fuente = [/^function mostrarListo\([\s\S]*?^\}/m, /^async function publicarAhora\([\s\S]*?^\}/m, /^\$\('confirmar-si'\)\.addEventListener\([\s\S]*?^\}\);/m]
    .map(r => r.exec(fuenteApp)[0]).join('\n');
  new Function(...Object.keys(deps), fuente)(...Object.values(deps));
  return { $, log, estado, confirmar: () => $('confirmar-si').clics[0]() };
}

await testA('confirmar: manda el registro, guarda la publicada y la pantalla de listo muestra el precio de la única variante', async () => {
  const m = montarPublicar({ talles: [{ color: 'Rojo', precio: 1500 }], respuesta: () => ({ id: 'MLA1', permalink: 'https://x/1' }) });
  await m.confirmar();
  assert.deepEqual(m.log.pedidos, [{ ruta: '/api/publicar', publicacion: { titulo: 'Remera' }, fotos: [], registro: 'reg-1' }]);
  assert.equal(m.estado.estadoReg, 'publicada');
  assert.equal(m.log.guardado.length, 1);
  assert.deepEqual(m.log.pantallas, ['listo']);
  assert.equal(m.$('listo-precio').textContent, '$1500');
  assert.equal(m.$('listo-texto').textContent, 'Quedó publicada (MLA1).');
});

await testA('pantalla de listo: avisa lo que ya había salido, con una y con varias', async () => {
  const una = montarPublicar({ respuesta: () => ({ id: 'MLA1', yaHabiaSalido: true }) });
  await una.confirmar();
  assert.match(una.$('listo-texto').textContent, /Ya había salido en el intento anterior: no se creó otra\./);
  assert.equal(una.$('listo-precio').textContent, '$15000');
  const varias = montarPublicar({ talles: [{ color: 'Rojo' }, { color: 'Azul' }], respuesta: () => ({ id: 'MLA1', items: [{ id: 'MLA1', yaHabiaSalido: true }, { id: 'MLA2' }] }) });
  await varias.confirmar();
  assert.match(varias.$('listo-texto').textContent, /1 de esas ya había salido/);
});

await testA('confirmar: una respuesta sin id no se da por publicada', async () => {
  const m = montarPublicar({ respuesta: () => ({}) });
  await m.confirmar();
  assert.equal(m.estado.estadoReg, 'revisada');
  assert.deepEqual([m.log.guardado, m.log.pantallas], [[], []]);
  assert.match(m.log.avisos[0].titulo, /^No sé si se publicó/);
  assert.equal(m.log.avisos[0].accion, undefined, 'sin botón para publicar igual: todavía no se miró nada');
});

await testA('confirmar: en duda ofrece «publicar igual» y solo ese botón manda publicarIgual', async () => {
  let enDuda = true;
  const m = montarPublicar({ respuesta: () => { if (enDuda) throw Object.assign(new Error('x'), { incierto: true, enDuda: true }); return { id: 'MLA9' }; } });
  await m.confirmar();
  assert.match(m.log.avisos[0].titulo, /^No la volví a crear/);
  assert.equal(m.log.avisos[0].accion.texto, 'No está: publicar igual');
  assert.equal(m.log.pedidos[0].publicarIgual, undefined);
  enDuda = false;
  const publicando = m.log.avisos[0].accion.alHacer();
  assert.equal(m.$('resultado-revision').hidden, true, 'el botón desaparece apenas se toca');
  await publicando;
  assert.equal(m.log.pedidos[1].publicarIgual, true);
  assert.equal(m.log.pedidos[1].registro, 'reg-1');
  assert.deepEqual(m.log.pantallas, ['listo']);
  // un rechazo común no ofrece nada
  const no = montarPublicar({ respuesta: () => { throw new Error('ML dijo que no'); } });
  await no.confirmar();
  assert.deepEqual(no.log.avisos, [{ titulo: 'No se publicó: ML dijo que no', accion: undefined }]);
});

await testA('confirmar: con varias variantes en duda el botón dice que manda todas; sacando la que ya está, sale solo la otra', () => publicadorFalso(async ({ llamar, publicarComoLaApp, cuerpo, creados, control }) => {
  const talles = [{ color: 'Rojo' }, { color: 'Azul' }];
  const color = it => it.attributes.find(a => a.id === 'COLOR')?.value_name;
  const respuesta = async (pedido, ruta) => {
    const r = await llamar(ruta, pedido);
    if (r.status >= 400) throw Object.assign(new Error(r.error), { incierto: r.incierto, enDuda: r.enDuda });
    return r;
  };
  const armar = async filas => {
    const c = cuerpo({ registro: 'reg-1', talles: filas });
    await llamar('/api/revisar', c);
    return montarPublicar({ talles: filas, publicacion: c.publicacion, fotos: c.fotos, respuesta });
  };
  // ninguna se confirma, pero Rojo sí quedó creada
  control.alCrear = it => { control.creaIgual = color(it) === 'Rojo'; return 'corte'; };
  await publicarComoLaApp(cuerpo({ registro: 'reg-1', talles }));
  control.alCrear = null;
  const dos = await armar(talles);
  await dos.confirmar();
  assert.equal(dos.log.avisos[0].accion.texto, 'No está ninguna: publicar todas igual');
  assert.match(dos.log.avisos[0].titulo, /Solo si no está ninguna, publicalas igual\. Si alguna ya está, sacala de la lista/);
  const una = await armar([{ color: 'Azul' }]);
  await una.confirmar();
  assert.equal(una.log.avisos[0].accion.texto, 'No está: publicar igual');
  await una.log.avisos[0].accion.alHacer();
  assert.deepEqual(creados.map(color), ['Rojo', 'Azul'], 'Rojo no se repite');
}));

/** El clic de «Publicar» (código real de app.js): la revisión contesta `revision` y `guardar` queda en manos de la prueba. */
function montarRevisar({ revision = { ok: true, fotos: ['p1'] } } = {}) {
  const els = {};
  const $ = id => (els[id] ||= { hidden: false, textContent: '', value: '', selectedOptions: [], clics: [], abierto: 0, showModal() { this.abierto++; }, close() {}, replaceChildren() {}, addEventListener(_, fn) { this.clics.push(fn); } });
  const log = { guardados: [], avisos: [], esperas: [] };
  const estado = { registroId: 'reg-1', fotos: [{ dataUrl: 'data:x' }], estadoReg: 'borrador' };
  let terminar;
  const deps = { ...front, $, estado, pesos: x => `$${x}`, document: { querySelectorAll: () => [] }, agregarDesdeCampo() {}, pendientes: () => ({ pendientes: [] }), esperar: t => log.esperas.push(t),
    api: async () => revision, leerPublicacion: () => ({ titulo: 'Remera', talles: [], envio: 'retiro', precio: 10, cantidad: 1 }), fotosParaEnviar: () => [],
    guardar: x => { log.guardados.push(structuredClone(x)); return new Promise(r => (terminar = r)); },
    avisos: (el, tipo, titulo) => log.avisos.push(titulo) };
  const fuente = [/^function guardarIdsDeFotos\([\s\S]*?^\}/m, /^\$\('publicar'\)\.addEventListener\([\s\S]*?^\}\);/m].map(r => r.exec(fuenteApp)[0]).join('\n');
  new Function(...Object.keys(deps), fuente)(...Object.values(deps));
  return { $, log, tocar: () => $('publicar').clics[0](), terminar: v => terminar(v) };
}

await testA('publicar: la confirmación se abre recién cuando quedaron guardados los ids de las fotos', async () => {
  const m = montarRevisar();
  const tocando = m.tocar();
  await tick();
  assert.deepEqual(m.log.guardados, [{ fotos: [{ dataUrl: 'data:x', id: 'p1' }] }]);
  assert.equal(m.$('confirmar').abierto, 0, 'todavía se está guardando');
  assert.notEqual(m.log.esperas.at(-1), '', 'y la pantalla sigue tapada: no se puede tocar de nuevo');
  m.terminar(true);
  await tocando;
  assert.equal(m.$('confirmar').abierto, 1);
  assert.equal(m.log.esperas.at(-1), '');
});

await testA('publicar: si el guardado falla no pide confirmar; con errores de la revisión se muestran esos igual', async () => {
  const m = montarRevisar();
  const tocando = m.tocar();
  await tick();
  m.terminar(false);
  await tocando;
  assert.equal(m.$('confirmar').abierto, 0);
  assert.match(m.log.avisos[0], /^No pude guardar/);
  assert.equal(m.log.esperas.at(-1), '');
  const mal = montarRevisar({ revision: { ok: false, fotos: ['p1'], errores: ['Falta la marca'] } });
  const otra = mal.tocar();
  await tick();
  mal.terminar(false);
  await otra;
  assert.deepEqual(mal.log.avisos, ['Antes de publicar, corregí esto:']);
});

/* ---------- editor de fotos: dejarla cuadrada (editor.js real, con lienzos de mentira) ---------- */

/** El editor abierto sobre una foto de `medidas`; los lienzos anotan lo que se les dibuja. */
async function montarEditor(medidas = '1200x675', pantalla = 800) {
  const salidas = [], elementos = {};
  const lienzo = (el = {}) => {
    el.ops = [];
    const ctx = {
      fillRect: (...a) => el.ops.push(['fill', ctx.fillStyle, ...a]),
      drawImage: (img, ...a) => el.ops.push(['draw', img, ...a]),
      getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(255) }),   // todo blanco
      putImageData: datos => el.ops.push(['put', datos]), translate() {}, rotate() {}
    };
    el.getContext = () => ctx;
    el.toDataURL = () => { salidas.push(el); return `data:image/jpeg;fake,${el.width}x${el.height}`; };
    return el;
  };
  const elemento = () => {
    const oyentes = {};
    return {
      style: {}, dataset: {}, atributos: {}, clases: new Set(), clientWidth: 600, nextElementSibling: {},
      get classList() { return { toggle: (c, si) => (si ? this.clases.add(c) : this.clases.delete(c)) }; },
      setAttribute(k, v) { this.atributos[k] = v; },
      addEventListener: (ev, fn) => (oyentes[ev] ||= []).push(fn),
      removeEventListener: (ev, fn) => { oyentes[ev] = (oyentes[ev] || []).filter(x => x !== fn); },
      disparar(ev, datos = {}) { for (const fn of oyentes[ev] || []) fn(datos); },
      getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {},
      click() { this.disparar('click', {}); },
      showModal() { this.open = true; }, close() { this.open = false; }
    };
  };
  const $ = id => elementos[id] ||= id === 'editor-lienzo' ? lienzo(elemento()) : elemento();
  const aspectos = ['', '1', '1.3333'].map(a => Object.assign(elemento(), { dataset: { aspecto: a } }));
  class Foto { set src(url) { [this.naturalWidth, this.naturalHeight] = url.split(',')[1].split('x').map(Number); queueMicrotask(() => this.onload()); } }
  class Pixeles { constructor(data, width, height) { Object.assign(this, { data, width, height }); } }
  const original = `data:image/jpeg;fake,${medidas}`;
  const estado = { fotos: [{ dataUrl: original, id: 'p1' }] };
  const deps = {
    $, estado, document: { createElement: () => lienzo(), querySelectorAll: () => aspectos }, Image: Foto, ImageData: Pixeles,
    addEventListener() {}, requestAnimationFrame: () => 0, innerHeight: pantalla, LADO_FOTO: 1200, LADO_MINIMO: 500,
    toast() {}, fotosCambiaron() {}, moverFoto() {}
  };
  const fuente = readFileSync(new URL('../editor.js', import.meta.url), 'utf8');
  const m = new Function(...Object.keys(deps), `${fuente}\nreturn { editor, abrirEditor, huboCambios, girarZona, cuadrarFoto, reemplazarFoto };`)(...Object.values(deps));
  await m.abrirEditor(0);
  return { ...m, $, estado, salidas, aspectos, original, tocar: id => $(id).click() };
}

await testA('editor: «Llenar el cuadro (recortar)» solo activa el recorte 1:1; la foto cambia recién con Aplicar', async () => {
  const m = await montarEditor();
  m.tocar('editor-llenar');
  assert.equal(m.editor.aspecto, 1);
  assert.equal(m.$('editor-medidas').textContent, '675 × 675 px');
  assert.equal(m.estado.fotos[0].dataUrl, m.original);
  m.tocar('editor-aplicar');
  assert.deepEqual(m.estado.fotos[0], { dataUrl: 'data:image/jpeg;fake,675x675', original: m.original });
});

await testA('editor: «Completar con blanco» exporta un cuadrado blanco con la foto entera centrada, sin cortar ni agrandar', async () => {
  const m = await montarEditor();
  m.tocar('editor-blanco');
  assert.equal(m.$('editor-recorte').hidden, true);
  assert.equal(m.$('editor-medidas').textContent, '1200 × 1200 px');
  assert.equal(m.huboCambios(), true);
  assert.equal(m.estado.fotos[0].dataUrl, m.original, 'nada cambia antes de Aplicar');
  m.tocar('editor-aplicar');
  const cuadro = m.salidas.at(-1);
  assert.deepEqual(cuadro.ops[0], ['fill', '#fff', 0, 0, 1200, 1200]);
  const [, foto, x, y] = cuadro.ops[1];
  assert.deepEqual([x, y, foto.width, foto.height], [0, 263, 1200, 675]);
  assert.deepEqual(foto.ops[0].slice(2), [0, 0, 1200, 675, 0, 0, 1200, 675], 'la foto entera');
  assert.deepEqual(m.estado.fotos[0], { dataUrl: 'data:image/jpeg;fake,1200x1200', original: m.original, zona: { x: 0, y: 263 / 1200, w: 1, h: 675 / 1200 } });
});

await testA('editor: el blanco se deshace con Restablecer, con otro toque o eligiendo un recorte; en una foto cuadrada no se ofrece', async () => {
  const m = await montarEditor('800x1200');
  m.tocar('editor-blanco');
  m.tocar('editor-restablecer');
  await new Promise(ok => setTimeout(ok, 0));
  assert.deepEqual([m.editor.completar, m.huboCambios(), m.$('editor-blanco').atributos['aria-pressed']], [false, false, 'false']);
  m.tocar('editor-blanco');
  m.tocar('editor-blanco');
  assert.deepEqual([m.editor.completar, m.huboCambios(), m.$('editor-recorte').hidden], [false, false, false]);
  for (const otro of [() => m.aspectos[2].click(), () => m.tocar('editor-llenar')]) {
    m.tocar('editor-blanco');
    otro();
    assert.deepEqual([m.editor.completar, m.$('editor-recorte').hidden], [false, false]);
  }
  assert.equal((await montarEditor('900x900')).$('editor-blanco').disabled, true);
});

/** Arrastra la esquina de abajo a la derecha del recorte hasta (x, y) de la vista. */
function arrastrarEsquina(m, x, y) {
  const caja = m.$('editor-recorte');
  const asa = { closest: () => ({ dataset: { asa: 'se' } }) };
  caja.disparar('pointerdown', { target: asa, clientX: 0, clientY: 0, pointerId: 1, preventDefault() {} });
  caja.disparar('pointermove', { clientX: x, clientY: y });
  caja.disparar('pointerup', {});
}

await testA('editor: con 1:1, achicar desde la esquina da siempre un cuadrado exacto (la vista tiene los lados redondeados)', async () => {
  const m = await montarEditor('675x1200', 768);   // vista de 225 × 399: los dos lados no escalan igual
  assert.deepEqual([m.$('editor-lienzo').width, m.$('editor-lienzo').height], [225, 399]);
  for (let lado = 60; lado <= 220; lado += 7) {
    m.tocar('editor-llenar');
    const r = m.editor.recorte;
    arrastrarEsquina(m, r.x * 225 + lado, r.y * 399 + lado);
    const [w, h] = m.$('editor-medidas').textContent.match(/\d+/g).map(Number);
    assert.equal(w, h, `recorte de ${lado} px en la vista`);
  }
  const medidas = m.$('editor-medidas').textContent.match(/\d+/g)[0];
  m.tocar('editor-aplicar');
  assert.equal(m.estado.fotos[0].dataUrl, `data:image/jpeg;fake,${medidas}x${medidas}`);
});

await testA('editor: en una foto casi cuadrada (1200 × 1199), «Llenar el cuadro» y Aplicar la dejan cuadrada; sin tocar nada no cambia', async () => {
  const quieto = await montarEditor('1200x1199');
  assert.equal(quieto.huboCambios(), false);
  quieto.tocar('editor-aplicar');
  assert.deepEqual(quieto.estado.fotos[0], { dataUrl: quieto.original, id: 'p1' });
  const m = await montarEditor('1200x1199');
  m.tocar('editor-llenar');
  m.tocar('editor-aplicar');
  assert.equal(m.estado.fotos[0].dataUrl, 'data:image/jpeg;fake,1199x1199');
});

const pixel = (datos, x, y) => datos.data[(y * datos.width + x) * 4];
const bajarBrillo = m => m.$('aj-brillo').disparar('input', { target: { value: '-20', nextElementSibling: {} } });
const ultimoPuesto = lienzo => lienzo.ops.filter(o => o[0] === 'put').at(-1)[1];

await testA('editor: el margen blanco sigue blanco al reabrir y bajar el brillo, también girada; recortando adentro de la foto deja de haber margen', async () => {
  const m = await montarEditor();   // 1200 × 675
  m.tocar('editor-blanco');
  m.tocar('editor-aplicar');
  const zona = m.estado.fotos[0].zona;
  await m.abrirEditor(0);
  bajarBrillo(m);
  m.tocar('editor-aplicar');
  let datos = ultimoPuesto(m.salidas.at(-1));
  assert.deepEqual([pixel(datos, 600, 10), pixel(datos, 600, 262), pixel(datos, 600, 263), pixel(datos, 600, 937), pixel(datos, 600, 938)], [255, 255, 204, 204, 255]);
  assert.deepEqual(m.estado.fotos[0].zona, zona);
  assert.equal(m.estado.fotos[0].original, m.original);

  await m.abrirEditor(0);
  m.tocar('editor-der');
  bajarBrillo(m);
  m.tocar('editor-aplicar');
  datos = ultimoPuesto(m.salidas.at(-1));
  assert.deepEqual([pixel(datos, 10, 600), pixel(datos, 600, 600), pixel(datos, 600, 10), pixel(datos, 1190, 600)], [255, 204, 204, 255]);

  await m.abrirEditor(0);
  m.editor.recorte = { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };
  m.tocar('editor-aplicar');
  assert.equal('zona' in m.estado.fotos[0], false);

  await m.abrirEditor(0);
  m.tocar('editor-original');
  assert.deepEqual(m.estado.fotos[0], { dataUrl: m.original });
});

await testA('editor: una copia que ya traía margen lo recupera al volver a la original; girarZona ida y vuelta', async () => {
  const m = await montarEditor('1200x1200');
  const zona = { x: 0, y: 0.25, w: 1, h: 0.5 };
  m.estado.fotos[0].zona = zona;
  await m.abrirEditor(0);
  bajarBrillo(m);
  m.editor.recorte = { x: 0, y: 0, w: 1, h: 0.5 };
  m.tocar('editor-aplicar');
  assert.deepEqual(m.estado.fotos[0].zona, { x: 0, y: 0.5, w: 1, h: 0.5 });
  await m.abrirEditor(0);
  m.tocar('editor-original');
  assert.deepEqual(m.estado.fotos[0], { dataUrl: m.original, zona });
  assert.deepEqual(m.girarZona(m.girarZona(zona, 1), -1), zona);
  assert.deepEqual(m.girarZona(zona, 1), { x: 0.25, y: 0, w: 0.5, h: 1 });
  assert.equal(m.girarZona(undefined, 1), null);
  assert.match(fuenteApp, /if \(f\.zona\) f\.zona = girarZona\(f\.zona, 1\);/, 'rotar desde la miniatura gira también el margen');
});

test('cola: la foto editada pasa con su original y su margen (se puede volver atrás), sin el id de MercadoLibre', () => {
  const zona = { x: 0, y: 0.25, w: 1, h: 0.5 };
  const foto = { dataUrl: 'data:image/jpeg;base64,B', original: 'data:image/jpeg;base64,A', zona, zonaOriginal: zona, id: 'F1' };
  const pasa = { dataUrl: foto.dataUrl, original: foto.original, zona, zonaOriginal: zona };
  const guardada = front.colaParaGuardar([{ numero: 1, estado: 'pendiente', fotos: [foto] }]);
  assert.deepEqual(guardada[0].fotos, [pasa]);
  assert.deepEqual(front.colaRestaurada(JSON.parse(JSON.stringify(guardada)))[0].fotos, [pasa]);
  const rara = { dataUrl: foto.dataUrl, original: 'https://x', zona: { x: 0 }, zonaOriginal: 'x' };
  assert.deepEqual(front.colaRestaurada([{ numero: 1, estado: 'pendiente', fotos: [rara] }])[0].fotos, [{ dataUrl: foto.dataUrl }]);
  assert.match(fuenteApp, /const fotos = estado\.fotos\.map\(fotoDeCola\);/);
});

test('la foto principal no tiene gris alrededor: el cuadro usa el color de la tarjeta', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /^\.foto-principal \{ margin[^}]*background: var\(--tarjeta\);/m);
});

test('la foto principal: «Usar de portada» va arriba y «Editar foto» abajo, así no se pisan en la columna angosta', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  assert.match(css, /^\.usar-portada \{[^}]*left: 8px; top: 8px;/m);
  assert.match(css, /^\.editar-foto \{[^}]*right: 8px; bottom: 8px;/m);
});

/* ---------- preguntas del panel: el dibujo REAL de app.js con un DOM de mentira ---------- */

/** `dibujarPreguntas` sobre dos preguntas; `fila(i)` da el texto y los botones de la que se ve en ese lugar. */
function montarPreguntas({ api = async () => ({ ok: true }) } = {}) {
  const nuevo = tag => ({ tag, children: [], dataset: {}, value: '', disabled: false, textContent: '', setAttribute() {}, focus() {},
    append(...x) { this.children.push(...x); }, replaceChildren(...x) { this.children = x; } });
  const els = {};
  const $ = id => (els[id] ||= nuevo(id));
  const pub = { preguntas: [{ id: '1', registroId: 'reg-1', texto: '¿Sigue?', fecha: '' }, { id: '2', registroId: 'reg-1', texto: '¿Mide?', fecha: '' }] };
  const toasts = [];
  let dibujar;
  const panel = { preguntaRespondida: q => { pub.preguntas = pub.preguntas.filter(x => x.id !== q.id); dibujar(); } };
  const deps = { $, pub, api, panel, document: { createElement: nuevo }, toast: t => toasts.push(t), fecha: () => '', respuestas: { barra: () => nuevo('details') } };
  dibujar = new Function(...Object.keys(deps), `${/^function dibujarPreguntas\([\s\S]*?^\}/m.exec(fuenteApp)[0]}\nreturn dibujarPreguntas;`)(...Object.values(deps));
  dibujar();
  const fila = i => {
    const li = $('pub-preguntas').children[i];
    const [, , ta, botones] = li.children;
    return { ta, sugerir: botones.children[0], enviar: botones.children[1] };
  };
  return { fila, toasts, pub, cuantas: () => $('pub-preguntas').children.length };
}

/** `api` que no contesta sola: `espera.borrador` / `espera.responder` dejan decidir cuándo (y cómo) llega cada una. */
function apiAMano() {
  const espera = {};
  return { espera, api: ruta => new Promise((si, no) => (espera[ruta.split('/').at(-1)] = { si, no })) };
}

await testA('preguntas: contestar una no borra lo escrito en las otras', async () => {
  const m = montarPreguntas();
  const otra = m.fila(1);
  otra.ta.value = 'Mide 180 cm';
  m.fila(0).ta.value = 'Sí, sigue';
  await m.fila(0).enviar.onclick();
  assert.equal(m.cuantas(), 1);
  assert.equal(m.fila(0).ta.value, 'Mide 180 cm');
  assert.equal(m.fila(0).ta, otra.ta, 'es la misma caja, no una redibujada');
});

await testA('preguntas: el borrador de Claude que llega tarde no pisa la respuesta que se escribió mientras tanto', async () => {
  let llega;
  const m = montarPreguntas({ api: () => new Promise(r => (llega = r)) });
  const { ta, sugerir } = m.fila(0);
  let pedido = sugerir.onclick();
  ta.value = 'No, ya la vendí';
  llega({ texto: 'Sí, sigue disponible' });
  await pedido;
  assert.equal(ta.value, 'No, ya la vendí');
  assert.match(m.toasts.at(-1), /^Dejé lo que escribiste/);
  assert.deepEqual([sugerir.disabled, sugerir.textContent], [false, '✨ Sugerir respuesta']);
  // sin tocar la caja (tenga lo que tenga al pedirla), la sugerencia entra como siempre
  pedido = sugerir.onclick();
  llega({ texto: 'Sí, sigue disponible' });
  await pedido;
  assert.equal(ta.value, 'Sí, sigue disponible');
  assert.equal(m.toasts.length, 1);
});

await testA('preguntas: el borrador que llega con la respuesta ya mandada (o mandándose) no avisa nada que tape «Respuesta enviada.»', async () => {
  for (const enMarcha of [false, true]) for (const falla of [false, true]) {
    const { espera, api } = apiAMano();
    const m = montarPreguntas({ api });
    const { ta, sugerir, enviar } = m.fila(0);
    const pedido = sugerir.onclick();
    ta.value = 'No, ya la vendí';
    const envio = enviar.onclick();
    if (!enMarcha) { espera.responder.si({ ok: true }); await envio; }
    if (falla) espera.borrador.no(new Error('Claude no contestó')); else espera.borrador.si({ texto: 'Sí, sigue disponible' });
    await pedido;
    if (enMarcha) { espera.responder.si({ ok: true }); await envio; }
    assert.deepEqual(m.toasts, ['Respuesta enviada.'], `envío en marcha: ${enMarcha}, borrador con error: ${falla}`);
  }
});

await testA('preguntas: lo que se mandó sin esperar la sugerencia no se cambia por ella; y con otra publicación abierta no hay cartel', async () => {
  const { espera, api } = apiAMano();
  const m = montarPreguntas({ api });
  const { ta, sugerir, enviar } = m.fila(0);
  // ya estaba escrito al pedirla: si el envío falla, en la caja sigue lo que se mandó
  ta.value = 'No, ya la vendí';
  let pedido = sugerir.onclick();
  const envio = enviar.onclick();
  espera.borrador.si({ texto: 'Sí, sigue disponible' });
  await pedido;
  espera.responder.no(new Error('Sin señal.'));
  await envio;
  assert.equal(ta.value, 'No, ya la vendí');
  assert.deepEqual(m.toasts, ['Sin señal.']);
  // mientras Claude pensaba se pasó a otra publicación: el cartel hablaría de una pregunta que no está a la vista
  pedido = sugerir.onclick();
  ta.value = 'Otra cosa';
  m.pub.preguntas = [{ id: '9', registroId: 'reg-2', texto: '¿Color?', fecha: '' }];
  espera.borrador.si({ texto: 'Sí, sigue disponible' });
  await pedido;
  assert.deepEqual([m.toasts.length, ta.value], [1, 'Otra cosa']);
});

/* ---------- respuestas guardadas: el código REAL de respuestas.js ---------- */

const RespuestasVY = createRequire(import.meta.url)('../respuestas.js');

/** El módulo real con un DOM mínimo y el almacén en memoria (`roto`: no deja escribir). */
function montarRespuestas({ guardadas, roto = false } = {}) {
  const els = new Map();
  const crear = tag => ({ tag, hijos: [], textContent: '', value: '', className: '', hidden: false, disabled: false, setAttribute() {}, focus() { this.foco = true; },
    replaceChildren(...h) { this.hijos = h; }, append(...h) { this.hijos.push(...h); } });
  const $ = id => { if (!els.has(id)) els.set(id, Object.assign(crear('x'), { abierto: false, showModal() { this.abierto = true; }, close() { this.abierto = false; } })); return els.get(id); };
  let dato = guardadas === undefined ? null : JSON.stringify(guardadas);
  const d = RespuestasVY.crearRespuestas({ $, crear, almacen: { leer: () => dato, escribir: v => { if (roto) throw new Error('lleno'); dato = v; } } });
  const escribir = t => { $('frases-texto').value = t; d.escribir(); };
  const nueva = t => { escribir(t); d.guardar(); };
  const enLista = () => $('frases-lista').hijos.map(li => li.hijos[0].textContent);
  const barra = (campo, opciones) => {
    const caja = d.barra(campo, opciones);
    const [, chips, aviso, editar] = caja.hijos;
    return { caja, chips: () => chips.hijos, aviso, editar };
  };
  return { d, $, crear, escribir, nueva, enLista, barra, guardado: () => JSON.parse(dato) };
}

await testA('respuestas guardadas: crear, editar, borrar y deshacer; sin vacías ni repetidas', async () => {
  const m = montarRespuestas();
  m.d.abrir();
  assert.deepEqual([m.$('frases').abierto, m.$('frases-vacio').hidden, m.d.textos()], [true, false, []]);
  m.nueva('  Hola.\r\nSí, está disponible.  ');
  m.nueva('Retiro por Caseros.');
  assert.deepEqual(m.guardado(), ['Hola.\nSí, está disponible.', 'Retiro por Caseros.']);
  assert.deepEqual([m.$('frases-texto').value, m.$('frases-vacio').hidden], ['', true]);
  m.nueva('Retiro por Caseros.');
  assert.match(m.$('frases-error').textContent, /Ya tenés esa respuesta/);
  assert.equal(m.$('frases-texto').value, 'Retiro por Caseros.', 'lo escrito queda');
  m.nueva('   ');
  assert.match(m.$('frases-error').textContent, /Escribí la respuesta/);
  m.nueva('x'.repeat(2001));
  assert.match(m.$('frases-error').textContent, /muy larga/);
  assert.equal(m.guardado().length, 2);

  m.escribir('');
  m.d.editar('Retiro por Caseros.');
  assert.deepEqual([m.$('frases-texto').value, m.$('frases-guardar').textContent, m.$('frases-cancelar').hidden], ['Retiro por Caseros.', 'Guardar cambios', false]);
  m.nueva('Retiro por Caseros, de 18 a 20.');
  assert.deepEqual(m.enLista(), ['Hola.\nSí, está disponible.', 'Retiro por Caseros, de 18 a 20.'], 'cambia en su lugar');

  m.d.borrar('Hola.\nSí, está disponible.');
  assert.deepEqual([m.enLista(), m.$('frases-deshacer').hidden], [['Retiro por Caseros, de 18 a 20.'], false]);
  m.d.deshacer();
  assert.deepEqual([m.enLista(), m.$('frases-deshacer').hidden], [['Hola.\nSí, está disponible.', 'Retiro por Caseros, de 18 a 20.'], true], 'vuelve a su lugar');
});

await testA('respuestas guardadas: lo que se está escribiendo no se pisa al editar otra, al borrar ni al reabrir; si no se puede guardar, queda en el cuadro', async () => {
  const m = montarRespuestas({ guardadas: ['Una', 'Dos'] });
  m.d.abrir();
  m.escribir('a medio escribir');
  m.d.editar('Una');
  assert.equal(m.$('frases-texto').value, 'a medio escribir');
  assert.match(m.$('frases-error').textContent, /Primero guardá/);
  m.d.cerrar();
  m.d.abrir();
  assert.equal(m.$('frases-texto').value, 'a medio escribir');
  m.escribir('');
  m.d.editar('Una');
  m.escribir('Una cambiada');
  m.d.borrar('Una');
  assert.equal(m.$('frases-texto').value, 'Una cambiada', 'lo escrito sigue, como una nueva');
  m.d.guardar();
  assert.deepEqual(m.guardado(), ['Dos', 'Una cambiada']);

  const roto = montarRespuestas({ roto: true });
  roto.nueva('No entra en el disco');
  assert.match(roto.$('frases-error').textContent, /No se pudo guardar/);
  assert.equal(roto.$('frases-texto').value, 'No entra en el disco');
});

await testA('respuestas guardadas: un toque la suma al cuadro sin pisar lo escrito ni enviar; si no entra, no se toca', async () => {
  const m = montarRespuestas({ guardadas: ['Sí, disponible.', 'x'.repeat(340)] });
  let avisados = 0;
  const campo = m.crear('textarea');
  const b = m.barra(campo, { max: 350, alInsertar: () => avisados++ });
  assert.deepEqual(b.chips().map(c => c.textContent.slice(0, 15)), ['Sí, disponible.', 'x'.repeat(15)]);
  b.chips()[0].onclick();
  assert.deepEqual([campo.value, avisados, campo.foco, b.caja.open], ['Sí, disponible.', 1, true, false]);
  campo.value = 'Hola, ¿cómo va?  \n';
  b.chips()[0].onclick();
  assert.equal(campo.value, 'Hola, ¿cómo va?\nSí, disponible.');
  const antes = campo.value;
  b.chips()[1].onclick();
  assert.deepEqual([campo.value, avisados], [antes, 2], 'no entra: ni se recorta ni se pisa');
  assert.match(b.aviso.textContent, /No entra.*350.*sobrarían 22/);
  campo.disabled = true;
  campo.value = '';
  b.chips()[0].onclick();
  assert.deepEqual([campo.value, avisados], ['', 2], 'enviando: no se toca');
  assert.deepEqual(RespuestasVY.insertar('abc', 'de', 6), { ok: true, texto: 'abc\nde' }, 'justo en el límite entra');
  assert.equal(RespuestasVY.insertar('abc', 'def', 6).ok, false);
});

await testA('respuestas guardadas: los botones de cada cuadro se actualizan al cambiar la lista; sin ninguna, lo dice y deja crearlas', async () => {
  const m = montarRespuestas();
  const b = m.barra(m.crear('textarea'), {});
  assert.deepEqual([b.chips().length, b.aviso.textContent], [0, 'Todavía no guardaste ninguna.']);
  b.editar.onclick();
  assert.equal(m.$('frases').abierto, true);
  m.nueva('Gracias por la compra.');
  assert.deepEqual([b.chips().map(c => c.textContent), b.aviso.textContent], [['Gracias por la compra.'], '']);
  m.d.borrar('Gracias por la compra.');
  assert.equal(b.chips().length, 0);
  // dos preguntas: las dos barras se crean antes de estar en la página
  const crearFuera = () => { const x = m.barra(m.crear('textarea'), {}); x.caja.isConnected = false; return x; };
  const barras = [crearFuera(), crearFuera()];
  barras.forEach(x => { x.caja.isConnected = true; });
  m.nueva('Sí, sigue.');
  assert.deepEqual(barras.map(x => x.chips().map(c => c.textContent)), [['Sí, sigue.'], ['Sí, sigue.']]);
});

await testA('respuestas guardadas: no entran datos solos, y van en el respaldo sin romper los de antes', async () => {
  const viejo = { app: 'VendeloYa', registros: [] };
  assert.equal('respuestas' in planImportacion(viejo, []), false);
  assert.equal(resumenImportacion(planImportacion(viejo, []), 0), '0 registros cargados');
  const plan = planImportacion({ ...viejo, respuestas: ['Ya está', 'Nueva', 7, '', 'Nueva', 'y'.repeat(2001)] }, []);
  const m = montarRespuestas({ guardadas: ['Ya está'] });
  assert.equal(m.d.sumar(plan.respuestas), 1);
  assert.deepEqual(m.guardado(), ['Ya está', 'Nueva']);
  assert.equal(m.d.sumar(undefined), 0);
  assert.equal(resumenImportacion(plan, 0, 1), '0 registros cargados · 1 respuesta guardada sumada');
  assert.match(fuenteApp, /respuestas: respuestas\.textos\(\) \}/);
  assert.match(fuenteApp, /resumenImportacion\(plan, hechos, respuestas\.sumar\(plan\.respuestas\)\)/);
  const lleno = montarRespuestas({ guardadas: Array.from({ length: 30 }, (_, i) => `f${i}`) });
  lleno.nueva('una más');
  assert.match(lleno.$('frases-error').textContent, /hasta 30/);
  // solo se guarda desde su diálogo: ni ventas.js ni el panel ni las preguntas tocan la lista
  const fuente = readFileSync(new URL('../respuestas.js', import.meta.url), 'utf8');
  assert.doesNotMatch(fuente, /\bdocument\b|\bfetch\(|api\(/);
  assert.doesNotMatch(fuenteApp, /respuestas\.guardar\((?!\))/);
});

await testA('respuestas guardadas: la de post-venta queda como borrador de esa venta y no envía nada', async () => {
  const m = await abierta();
  const r = montarRespuestas({ guardadas: ['Mañana de 10 a 18.'] });
  const b = r.barra(m.$('ventas-texto'), { max: VentasML.MAX_MENSAJE, alInsertar: m.d.escribir });
  b.chips()[0].onclick();
  assert.deepEqual([m.$('ventas-contador').textContent, m.$('ventas-revisar').disabled, m.posts().length], ['18 / 350', false, 0]);
  m.d.volver();
  await m.botones()[0].onclick();
  assert.equal(m.$('ventas-texto').value, 'Mañana de 10 a 18.');
  assert.match(fuenteApp, /\$\('ventas-frases'\)\.replaceChildren\(respuestas\.barra\(\$\('ventas-texto'\), \{ max: VentasML\.MAX_MENSAJE, alInsertar: ventasML\.escribir \}\)\);/);
});

/* ---------- cuadrar todas las fotos: cuadrar.js real con el «cómo queda» real de editor.js ---------- */

const CuadrarVY = createRequire(import.meta.url)('../cuadrar.js');
const fotoF = (medidas, extra = {}) => ({ dataUrl: `data:image/jpeg;fake,${medidas}`, ...extra });

/** El diálogo real; `frenar` deja las vistas previas esperando hasta `soltar()`. */
async function montarCuadrar(fotos, { frenar = false, mala = null } = {}) {
  const ed = await montarEditor('900x900');
  const els = new Map();
  const crear = tag => ({ tag, hijos: [], textContent: '', className: '', hidden: false, disabled: false, atributos: {}, setAttribute(k, v) { this.atributos[k] = v; },
    replaceChildren(...h) { this.hijos = h; }, append(...h) { this.hijos.push(...h); } });
  const $ = id => { if (!els.has(id)) els.set(id, Object.assign(crear('x'), { open: false, showModal() { this.open = true; }, close() { this.open = false; } })); return els.get(id); };
  const estado = { fotos, registro: 'reg-1' };
  const avisos = [], cambios = [], esperando = [];
  const d = CuadrarVY.crearCuadrar({
    $, crear, toast: (texto, opciones) => avisos.push({ texto, ...opciones }), fotos: () => estado.fotos, registro: () => estado.registro,
    medir: async url => { const [ancho, alto] = url.split(',')[1].split('x').map(Number); return { ancho, alto }; },
    cuadrarFoto: async (foto, modo) => {
      if (frenar) await new Promise(r => esperando.push(r));
      if (foto === mala) throw new Error('rota');
      return ed.cuadrarFoto(foto, modo);
    },
    reemplazarFoto: ed.reemplazarFoto,
    cambiaron: o => cambios.push(o)
  });
  const vistas = () => $('cuadrar-lista').hijos.map(li => li.hijos.map(f => f.hijos[0].src.split(',')[1]));
  // Se sueltan de la más nueva a la más vieja: así la vista previa anterior termina después que la actual.
  const soltar = async () => { while (esperando.length) { esperando.pop()(); await tick(); } };
  await d.revisar();
  return { d, $, estado, avisos, cambios, vistas, soltar, ed };
}

await testA('cuadrar una foto: lo mismo que «Completar con blanco» y «Llenar el cuadro» del editor, sin cambiarla', async () => {
  for (const [boton, modo, medida] of [['editor-blanco', 'blanco', '1200x1200'], ['editor-llenar', 'recortar', '675x675']]) {
    const m = await montarEditor('1200x675');
    const foto = { ...m.estado.fotos[0] };
    const sola = await m.cuadrarFoto(m.estado.fotos[0], modo);
    assert.deepEqual(m.estado.fotos[0], foto, 'solo muestra cómo quedaría');
    m.tocar(boton);
    m.tocar('editor-aplicar');
    assert.equal(sola.dataUrl, m.estado.fotos[0].dataUrl);
    assert.equal(sola.dataUrl, `data:image/jpeg;fake,${medida}`);
    assert.deepEqual(sola.zona ?? null, m.estado.fotos[0].zona ?? null);
  }
  const m = await montarEditor('900x900');
  const recorte = await m.cuadrarFoto(fotoF('1201x900'), 'recortar');
  assert.deepEqual(m.salidas.at(-1).ops.find(o => o[0] === 'draw').slice(2), [151, 0, 900, 900, 0, 0, 900, 900], 'el centro');
  assert.equal(recorte.zona, null);
  assert.equal((await m.cuadrarFoto(fotoF('2400x1200'), 'blanco')).dataUrl, 'data:image/jpeg;fake,1200x1200', 'no pasa del lado máximo');
});

await testA('cuadrar todas: el botón sale solo si alguna no es cuadrada, y nada cambia hasta confirmar', async () => {
  const cuadradas = await montarCuadrar([fotoF('900x900')]);
  assert.equal(cuadradas.$('cuadrar-abrir').hidden, true);
  assert.equal(cuadradas.d.abrir(), undefined);
  assert.equal(cuadradas.$('cuadrar').open, false);

  const fotos = [fotoF('1200x675', { id: 'P1' }), fotoF('900x900', { id: 'P2' }), fotoF('600x800', { id: 'P3' })];
  const copia = JSON.parse(JSON.stringify(fotos));
  const m = await montarCuadrar(fotos);
  assert.deepEqual([m.$('cuadrar-abrir').hidden, m.$('cuadrar-abrir').textContent], [false, '▣ Cuadrar todas las fotos (2 no son cuadradas)']);
  await m.d.abrir();
  assert.deepEqual([m.$('cuadrar-blanco').atributos['aria-pressed'], m.$('cuadrar-recortar').atributos['aria-pressed']], ['true', 'false'], 'con blanco por defecto');
  assert.deepEqual(m.vistas(), [['1200x675', '1200x1200'], ['600x800', '800x800']]);
  await m.d.elegir('recortar');
  assert.deepEqual(m.vistas(), [['1200x675', '675x675'], ['600x800', '600x600']]);
  assert.equal(m.$('cuadrar-si').textContent, 'Cuadrar 2 fotos');
  m.d.cerrar();
  m.d.confirmar();   // cerrado: no hace nada
  assert.deepEqual([fotos, m.cambios.length], [copia, 0]);
  await m.d.abrir();
  assert.equal(m.$('cuadrar-blanco').atributos['aria-pressed'], 'true', 'cada vez arranca en blanco');
});

await testA('cuadrar todas: confirmar guarda la original, y «Deshacer» deja todo como estaba (menos lo que se cambió después)', async () => {
  const zona = { x: 0, y: 0.25, w: 1, h: 0.5 };
  const fotos = [fotoF('1200x675', { id: 'P1' }), fotoF('900x900', { id: 'P2' }), fotoF('600x800', { id: 'P3', original: 'data:image/jpeg;fake,1x2', zona })];
  const copia = JSON.parse(JSON.stringify(fotos));
  const m = await montarCuadrar(fotos);
  await m.d.abrir();
  m.d.confirmar();
  assert.deepEqual(fotos.map(f => f.dataUrl.split(',')[1]), ['1200x1200', '900x900', '800x800']);
  assert.deepEqual([fotos[0].original, 'id' in fotos[0], fotos[2].original], [copia[0].dataUrl, false, 'data:image/jpeg;fake,1x2'], 'la primera original no se pierde');
  assert.deepEqual(fotos[1], copia[1], 'la cuadrada no se toca');
  assert.deepEqual([m.cambios, m.$('cuadrar-deshacer').hidden, m.avisos[0].accion], [[{ portada: true }], false, 'Deshacer']);
  await m.d.revisar();
  assert.deepEqual([m.$('cuadrar-abrir').hidden, m.$('cuadrar-deshacer').hidden], [true, false]);
  m.avisos[0].alAccion();
  assert.deepEqual(fotos, copia);
  assert.equal(m.$('cuadrar-deshacer').hidden, true);

  await m.d.revisar();
  await m.d.abrir();
  m.d.confirmar();
  fotos[0].dataUrl = 'data:image/jpeg;fake,500x500';   // editada después
  m.d.deshacer();
  assert.equal(fotos[0].dataUrl, 'data:image/jpeg;fake,500x500');
  assert.deepEqual(fotos[2], copia[2]);
  assert.match(m.avisos.at(-1).texto, /quedan como están/);

  await m.d.revisar();
  await m.d.abrir();
  m.d.confirmar();
  const quedo = JSON.stringify(fotos);
  m.estado.registro = 'reg-2';   // se pasó a otro borrador: ahí no hay nada que deshacer
  await m.d.revisar();
  assert.equal(m.$('cuadrar-deshacer').hidden, true);
  m.d.deshacer();
  assert.equal(JSON.stringify(fotos), quedo);
});

await testA('cuadrar todas: no se confirma a medio armar, una vista previa vieja no pisa a la nueva y una foto rota queda como está', async () => {
  const mala = fotoF('300x200');
  const fotos = [fotoF('1200x675'), mala];
  const m = await montarCuadrar(fotos, { frenar: true, mala });
  const primera = m.d.abrir();
  assert.deepEqual([m.$('cuadrar-si').disabled, m.$('cuadrar-estado').textContent], [true, 'Armando la vista previa…']);
  m.d.confirmar();
  assert.equal(m.cambios.length, 0);
  const segunda = m.d.elegir('recortar');
  await m.soltar();
  await Promise.all([primera, segunda]);
  assert.deepEqual(m.vistas(), [['1200x675', '675x675']], 'manda lo último que se eligió');
  assert.match(m.$('cuadrar-estado').textContent, /Una foto no se pudo leer/);
  assert.equal(m.$('cuadrar-si').textContent, 'Cuadrar 1 foto');
  m.d.confirmar();
  assert.equal(mala.dataUrl, 'data:image/jpeg;fake,300x200');
  assert.equal(fotos[0].dataUrl, 'data:image/jpeg;fake,675x675');
});

test('cuadrar todas está cableado y solo corre si se toca: ni abrir fotos ni guardar la llaman', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const fuente = readFileSync(new URL('../cuadrar.js', import.meta.url), 'utf8');
  for (const id of new Set([...fuente.matchAll(/\$\('(cuadrar[\w-]*)'/g)].map(m => m[1]))) assert.equal(html.split(`id="${id}"`).length, 2, `id ${id} una sola vez`);
  assert.ok(html.indexOf('src="cuadrar.js') > 0 && html.indexOf('src="cuadrar.js') < html.indexOf('src="app.js'));
  for (const [id, fn] of [['cuadrar-abrir', 'abrir'], ['cuadrar-deshacer', 'deshacer'], ['cuadrar-si', 'confirmar'], ['cuadrar-no', 'cerrar'], ['cuadrar-cerrar', 'cerrar']]) {
    assert.ok(fuenteApp.includes(`$('${id}').addEventListener('click', cuadrado.${fn});`), id);
  }
  assert.doesNotMatch(fuenteApp, /cuadrado\.(confirmar|abrir)\(/);
  assert.equal(fuenteApp.split('cuadrarFoto(').length, 2, 'solo la usa el diálogo');
});

/* ---------- ganancia por venta ---------- */

await testA('/api/ventas: comisión (por unidad × cantidad) y costo y envío del registro, sin pedirle nada más a MercadoLibre', async () => {
  const ordenes = [orden(1, { total_amount: 3000, order_items: [{ item: { id: 'MLA100000001', title: 'Mate' }, quantity: 3, unit_price: 1000, sale_fee: 130.5 }] }),
    orden(2, { order_items: [{ item: { id: 'MLA100000002', title: 'Termo' }, quantity: 1, unit_price: 2000, sale_fee: 0 }] })];
  await conVentas({ ordenes }, async ({ llamar, kv }) => {
    await llamar('/api/registros/registro-mate', { publicacion: { titulo: 'Mate', precio: 1000, costo: 400, costoEnvio: 250, envio: 'me2', envioGratis: true }, estado: 'publicada', ml: { id: 'MLA100000001' } }, 'PUT');
    await llamar('/api/registros/registro-termo', { publicacion: { titulo: 'Termo', precio: 2000, costo: 900, costoEnvio: 700, envio: 'retiro' }, estado: 'publicada', ml: { id: 'MLA100000002' } }, 'PUT');
    const leidos = [];
    const get = kv.get;
    kv.get = function (k, t) { if (k.startsWith('reg:')) leidos.push(k); return get.call(this, k, t); };
    let r = await llamar('/api/ventas');
    assert.deepEqual(r.pedidos, ['GET /orders/search?seller=1&sort=date_desc&offset=0&limit=20']);
    const linea = i => { const { comision, costo, costoEnvio, envioGratis } = r.ventas[i].productos[0]; return [comision, costo, costoEnvio, envioGratis]; };
    assert.deepEqual([linea(0), linea(1)], [[391.5, 400, 250, true], [0, 900, 0, false]], 'con retiro no hay envío que pagar');
    assert.deepEqual(leidos, [], 'salen del índice, sin abrir los registros');

    // un historial de antes (sin los costos en el índice): se leen una vez y quedan anotados
    await kv.put('regs', JSON.stringify(leerKV(kv, 'regs').map(({ costos, ...viejo }) => viejo)));
    r = await llamar('/api/ventas');
    assert.deepEqual(linea(0), [391.5, 400, 250, true]);
    assert.deepEqual(leidos.sort(), ['reg:registro-mate', 'reg:registro-termo']);
    leidos.length = 0;
    r = await llamar('/api/ventas');
    assert.deepEqual([linea(1), leidos], [[0, 900, 0, false], []]);
    assert.equal(leerKV(kv, 'regs').length, 2);
    sinSecretos(todoElKV(kv), 'el KV');
  });
});

const lineaG = (extra = {}) => ({ titulo: 'Cosa', cantidad: 1, precio: 1000, registroId: 'r1', comision: 130, costo: 400, costoEnvio: 0, envioGratis: false, ...extra });
const vendida = (productos, extra = {}) => ({ id: '1', estado: 'paid', pago: 'approved', envio: 'shipped', total: 1000, productos, ...extra });

test('ganancia: total − comisión − costo × cantidad − envío; las canceladas y devueltas no suman', () => {
  const g = VentasML.gananciaDeVenta;
  assert.deepEqual(g(vendida([lineaG()])), { estado: 'ok', total: 1000, comision: 130, costo: 400, envio: 0, ganancia: 470 });
  assert.equal(g(vendida([lineaG({ cantidad: 2, comision: 260 })], { total: 2000 })).ganancia, 940);
  assert.equal(g(vendida([lineaG({ cantidad: 3, costoEnvio: 200 })], { total: 3000 })).envio, 200, 'el envío va una vez, no por unidad');
  assert.equal(g(vendida([lineaG({ costoEnvio: 200 })], { envio: 'no_shipping' })).ganancia, 470, 'sin envío no se descuenta');
  const perdida = g(vendida([lineaG({ costo: 1200 })]));
  assert.deepEqual([perdida.ganancia, VentasML.textoDeGanancia(perdida, n => `$${n}`)], [-330, 'Perdés $330']);
  assert.equal(g(vendida([lineaG({ comision: 0 })])).ganancia, 600, 'comisión cero informada es cero');
  assert.deepEqual(g(vendida([lineaG()], { estado: 'cancelled' })), { estado: 'no-suma', motivo: 'Venta cancelada' });
  for (const pago of ['refunded', 'charged_back', 'cancelled', 'rejected']) assert.equal(g(vendida([lineaG()], { pago })).estado, 'no-suma', pago);
});

test('ganancia: un dato que falta no se toma como cero y se dice cuál', () => {
  const faltan = (p, extra) => VentasML.gananciaDeVenta(vendida([lineaG(p)], extra)).faltan;
  assert.deepEqual(faltan({ comision: null }), ['la comisión de MercadoLibre']);
  assert.deepEqual(faltan({ comision: undefined }), ['la comisión de MercadoLibre']);
  assert.deepEqual(faltan({ costo: 0 }), ['el costo del producto']);
  assert.deepEqual(faltan({ costo: undefined, registroId: null }), ['el producto en la app (no es de un registro)']);
  assert.deepEqual(faltan({ envioGratis: true }), ['el costo del envío que pagás vos']);
  assert.deepEqual(faltan({}, { total: null }), ['el total de la venta']);
  const dos = VentasML.gananciaDeVenta(vendida([lineaG(), lineaG({ costo: 0, comision: null })]));
  assert.equal(VentasML.textoDeGanancia(dos, String), 'Sin calcular: falta la comisión de MercadoLibre y el costo del producto.');
});

await testA('ventas (diálogo): cada venta dice cuánto queda o qué falta, y arriba el total de lo listado', async () => {
  const lista = [ventaF('1', { total: 1000, productos: [lineaG()] }), ventaF('2', { total: 500, productos: [lineaG({ costo: 0 })] }), ventaF('3', { estado: 'cancelled', productos: [lineaG()] })];
  const m = montarVentas(ruta => (ruta === '/api/ventas?desde=0' ? { ventas: lista, siguiente: 20 }
    : ruta === '/api/ventas?desde=20' ? { ventas: [ventaF('4', { total: 2000, productos: [lineaG({ costo: 100, comision: 200 })] })], siguiente: null } : charlaF()));
  await m.d.abrir();
  const lineaDe = i => m.botones()[i].hijos.at(-1);
  assert.deepEqual([lineaDe(0).textContent, lineaDe(0).className], ['Te quedan $470', 'venta-ganancia gana']);
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  for (const clase of lineaDe(0).className.split(' ')) assert.doesNotMatch(css, new RegExp(`^\\.${clase} \\{`, 'm'), `la clase «${clase}» no pisa un estilo general`);
  assert.deepEqual([lineaDe(1).textContent, lineaDe(1).className], ['Sin calcular: falta el costo del producto.', 'venta-ganancia']);
  assert.equal(lineaDe(2).textContent, 'Venta cancelada: no suma.');
  const totales = () => m.$('ventas-totales').hijos.map(h => h.textContent);
  assert.deepEqual(totales().slice(0, 2), ['Te quedan $470 de $1000 vendidos', '1 venta calculada de 3 listadas · 1 sin calcular (en cada una dice qué falta) · 1 cancelada o devuelta no suma']);
  await m.d.verMas();
  assert.equal(totales()[0], 'Te quedan $2170 de $3000 vendidos');
  await m.botones()[0].onclick();
  assert.deepEqual(m.$('ventas-venta').hijos.slice(-2).map(h => h.textContent), ['Te quedan $470', 'Total $1000 − comisión $130 − costo $400']);

  const ninguna = montarVentas(() => ({ ventas: [ventaF('1')], siguiente: null }));
  await ninguna.d.abrir();
  assert.match(ninguna.$('ventas-totales').hijos[0].textContent, /todavía no se puede calcular ninguna/);
  const vacio = montarVentas(() => ({ ventas: [], siguiente: null }));
  await vacio.d.abrir();
  assert.equal(vacio.$('ventas-totales').hidden, true);
});

await testA('ganancia en el demo: hay calculadas, una sin calcular y una cancelada', async () => {
  const demo = VentasML.crearDemo({ registros: () => ['registro-demo'] });
  const a = await demo('/api/ventas?desde=0'), b = await demo('/api/ventas?desde=20');
  assert.deepEqual([...a.ventas, ...b.ventas].map(v => VentasML.gananciaDeVenta(v).estado), ['ok', 'ok', 'falta', 'no-suma']);
});

/* ---------- para revisar: el código REAL de para-revisar.js ---------- */

const ParaRevisar = createRequire(import.meta.url)('../para-revisar.js');
const regP = (id, extra = {}) => ({ id, titulo: `Cosa ${id}`, estado: 'publicada', thumb: '', ...extra });
const segP = (extra = {}) => ({ estado: 'activa', vendidas: 0, disponibles: 1, visitas: 3, preguntas: 0, ...extra });
const idsDe = r => Object.fromEntries(Object.entries(r.grupos).map(([g, lista]) => [g, lista.map(x => `${x.registro.id}: ${x.detalle}`)]));
const nada = { preguntas: [], pausadas: [], sinStock: [], sinVentas: [] };

test('para revisar: junta preguntas, pausadas, sin stock y con visitas sin ventas; lo cerrado y los borradores no', () => {
  const registros = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(id => regP(id)).concat(regP('borrador', { estado: 'borrador' }));
  const seguimiento = {
    a: segP({ preguntas: 1 }), b: segP({ preguntas: 3, visitas: 80 }), c: segP({ estado: 'pausada', disponibles: 0, visitas: 200 }),
    d: segP({ visitas: 29 }), e: segP({ visitas: 30 }), f: segP({ visitas: 90, vendidas: 1 }),
    g: segP({ estado: 'vendida', disponibles: 0, vendidas: 1, visitas: 90 }), h: segP({ estado: 'finalizada', disponibles: 0, visitas: 90 }),
    borrador: segP({ preguntas: 5 })
  };
  assert.deepEqual(idsDe(ParaRevisar.armarRevision(registros, seguimiento)), {
    preguntas: ['b: 3 preguntas sin responder', 'a: 1 pregunta sin responder'],
    pausadas: ['c: Pausada'],
    sinStock: ['c: Sin unidades disponibles'],
    sinVentas: ['b: 80 visitas y ninguna venta', 'e: 30 visitas y ninguna venta']
  });
});

test('para revisar: con varios talles dice cuáles están pausados o sin stock', () => {
  const talles = [{ talle: '40', estado: 'activa', disponibles: 2 }, { talle: '41', estado: 'pausada', disponibles: 3 }, { talle: '42', estado: 'vendida', disponibles: 0 }, { talle: '43', estado: 'activa', disponibles: 0 }];
  const r = ParaRevisar.armarRevision([regP('z'), regP('c')], { z: segP({ vendidas: 1, disponibles: 5, talles }),
    c: segP({ disponibles: 1, talles: [{ talle: null, estado: 'activa', disponibles: 1 }, { talle: null, estado: 'pausada', disponibles: 0 }] }) });
  assert.deepEqual(idsDe(r), { ...nada, pausadas: ['z: Pausado: talle 41', 'c: Pausado: 1 de 2 variantes'], sinStock: ['z: Sin stock: talles 42 y 43', 'c: Sin stock: 1 de 2 variantes'] });
});

test('para revisar: mensajes claros si no hay nada, si falta el seguimiento o si faltan datos', () => {
  const m = (registros, seguimiento) => ParaRevisar.mensajesDeRevision(ParaRevisar.armarRevision(registros, seguimiento));
  assert.match(m([regP('b', { estado: 'borrador' })], {}).estado, /No hay publicaciones publicadas/);
  assert.match(m([regP('a'), regP('b')], {}).estado, /Falta el seguimiento/);
  assert.deepEqual(m([regP('a')], { a: segP() }), { estado: 'No hay nada para revisar: todo al día.', notas: '' });
  assert.deepEqual(m([regP('a'), regP('b'), regP('c')], { a: segP({ preguntas: null, visitas: null }), b: segP({ visitas: null }) }), {
    estado: 'En lo que se pudo revisar no hay nada pendiente.',
    notas: '1 publicación quedó sin seguimiento: no se pudo revisar. No se pudieron consultar las preguntas. 2 activas no tienen dato de visitas.'
  });
  assert.equal(m([regP('a')], { a: segP({ preguntas: 2 }) }).estado, '', 'habiendo lista, no hay cartel');
});

/** El diálogo real con un DOM mínimo. */
function montarParaRevisar({ registros = [], seguimiento = {}, actualizar = async () => {} } = {}) {
  const els = new Map();
  const crear = tag => ({ tag, hijos: [], textContent: '', className: '', hidden: false, disabled: false, replaceChildren(...h) { this.hijos = h; }, append(...h) { this.hijos.push(...h); } });
  const $ = id => { if (!els.has(id)) els.set(id, Object.assign(crear('x'), { open: false, showModal() { this.open = true; }, close() { this.open = false; } })); return els.get(id); };
  const estado = { registros, seguimiento };
  const abiertos = [];
  const d = ParaRevisar.crearParaRevisar({ $, crear, registros: () => estado.registros, seguimiento: () => estado.seguimiento,
    actualizado: () => 'recién actualizado', actualizar: () => actualizar(estado), abrirPublicacion: r => abiertos.push(r) });
  const secciones = () => $('pararevisar-grupos').hijos.map(s => [s.hijos[0].textContent, s.hijos[2].hijos.map(li => li.hijos[0].hijos[1].hijos[0].textContent)]);
  const boton = (seccion, i) => $('pararevisar-grupos').hijos[seccion].hijos[2].hijos[i].hijos[0];
  return { d, $, estado, abiertos, secciones, boton };
}

await testA('para revisar (pantalla): cada una abre su panel y la lista queda detrás; al volver muestra lo último', async () => {
  const registros = [regP('a'), regP('b')];
  const m = montarParaRevisar({ registros, seguimiento: { a: segP({ preguntas: 1 }), b: segP({ estado: 'pausada' }) } });
  m.d.pintar();
  assert.equal(m.$('pararevisar-grupos').hijos.length, 0, 'cerrado no dibuja');
  m.d.abrir();
  assert.deepEqual(m.secciones(), [['Preguntas sin responder (1)', ['Cosa a']], ['Pausadas (1)', ['Cosa b']]]);
  m.boton(0, 0).onclick();
  assert.deepEqual([m.abiertos, m.$('pararevisar').open], [[registros[0]], true]);
  m.estado.seguimiento = { a: segP(), b: segP() };
  m.d.pintar();
  assert.deepEqual([m.secciones(), m.$('pararevisar-estado').textContent], [[], 'No hay nada para revisar: todo al día.']);
  assert.equal(m.$('pararevisar-cuando').textContent, 'recién actualizado');
});

await testA('para revisar (pantalla): «Actualizar» pide el seguimiento una vez y aguanta que falle', async () => {
  let pedidos = 0, soltar;
  const m = montarParaRevisar({ registros: [regP('a')], actualizar: async estado => { pedidos++; await new Promise(r => { soltar = r; }); estado.seguimiento = { a: segP({ preguntas: 2 }) }; } });
  m.d.abrir();
  assert.match(m.$('pararevisar-estado').textContent, /Falta el seguimiento/);
  const uno = m.d.actualizar();
  m.d.actualizar();
  assert.deepEqual([pedidos, m.$('pararevisar-actualizar').disabled, m.$('pararevisar-estado').textContent], [1, true, 'Preguntándole a MercadoLibre…']);
  soltar();
  await uno;
  assert.deepEqual([m.secciones().length, m.$('pararevisar-actualizar').disabled], [1, false]);

  const caido = montarParaRevisar({ registros: [regP('a')], actualizar: async () => { throw new Error('sin red'); } });
  caido.d.abrir();
  await caido.d.actualizar();
  assert.match(caido.$('pararevisar-estado').textContent, /Falta el seguimiento/);
});

test('para revisar está cableado: se redibuja con el historial y al cerrar el panel, y republicar la cierra', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const fuente = readFileSync(new URL('../para-revisar.js', import.meta.url), 'utf8');
  for (const id of new Set([...fuente.matchAll(/\$\('(pararevisar[\w-]*)'/g)].map(m => m[1]).concat('pararevisar-abrir'))) assert.equal(html.split(`id="${id}"`).length, 2, `id ${id} una sola vez`);
  assert.ok(html.indexOf('src="para-revisar.js') > 0 && html.indexOf('src="para-revisar.js') < html.indexOf('src="app.js'));
  assert.doesNotMatch(fuente, /\bfetch\(|api\(/, 'no pide nada por su cuenta');
  assert.match(fuenteApp, /\$\('pub'\)\.addEventListener\('close', paraRevisar\.pintar\);/);
  assert.match(fuenteApp, /paraRevisar\.pintar\(\);/);
  assert.match(fuenteApp, /\$\('pub'\)\.close\(\);\r?\n\s*paraRevisar\.cerrar\(\);[^\n]*\r?\n\s*await hacerOtraIgual/);
});

/* ---------- avisos de ventas y de mensajes de post-venta ---------- */

const hace = min => new Date(Date.now() - min * 60e3).toISOString();
const dentro = min => new Date(Date.now() + min * 60e3).toISOString();
const TODOS = { preguntas: true, ventas: true, mensajes: true };
const conTipos = (s, tipos) => ({ ...s.cuerpo, tipos });
const ordenAviso = (id, extra = {}) => ({ id, status: 'paid', date_created: dentro(1), date_closed: dentro(1), total_amount: 45000,
  order_items: [{ quantity: 1, item: { id: 'MLA1', title: 'Taladro percutor' } }],
  buyer: { id: 777, nickname: 'COMPRADORSECRETO', first_name: 'Nombresecreto', phone: { number: '1155550000' } }, ...extra });
const mensajeAviso = (id, extra = {}) => ({ id, from: { user_id: 777 }, text: 'Vivo en Calle Secreta 123, mi tel es 1155550000', message_date: { created: dentro(1) }, ...extra });

/** MercadoLibre de mentira para ventas y mensajes: `m` se puede ir cambiando entre vueltas. */
function mlNovedades(m) {
  return ruta => {
    if (ruta.startsWith('/orders/search')) return m.fallaVentas || { status: 200, cuerpo: { results: m.ordenes || [] } };
    if (ruta.startsWith('/messages/unread')) return m.fallaSinLeer || { status: 200, cuerpo: { user_id: 1, results: Object.entries(m.charlas || {}).map(([id, c]) => ({ resource: `/packs/${id}/sellers/1`, count: c.length })) } };
    const c = /^\/messages\/packs\/(\d+)\/sellers\/1\?/.exec(ruta);
    if (c) return { status: 200, cuerpo: { messages: m.charlas[c[1]] || [] } };
    return null;
  };
}
const textosEnviados = (r, s) => r.enviados.filter(e => e.url === s.endpoint).map(e => JSON.parse(descifrar(e.init.body, s)));
const nadaPrivado = (texto, que) => assert.doesNotMatch(texto, /SECRETO|secreto(?!")|Secreta|1155550000/i, que);

await testA('avisos (tipos): al activar se anota desde cuándo; lo anotado antes sigue solo con preguntas; reabrir no cambia la elección', async () => {
  const viejo = suscriptor(1), nuevo = suscriptor(2);
  await conAvisos({}, async ({ kv, llamar }) => {
    await llamar('/api/avisos/clave');
    let r = await llamar('/api/avisos/suscribir', viejo.cuerpo);
    assert.deepEqual(r.tipos, { preguntas: true, ventas: false, mensajes: false });
    assert.ok(!kv.datos.has('push:ventas') && !kv.datos.has('push:mensajes'));
    r = await llamar('/api/avisos/suscribir', conTipos(nuevo, TODOS));
    assert.deepEqual(r.tipos, TODOS);
    const desde = Date.parse(leerKV(kv, 'push:ventas').desde);
    assert.ok(Math.abs(Date.now() - desde) < 5000);
    assert.ok(kv.datos.has('push:mensajes'));
    kv.escrituras.length = 0;
    r = await llamar('/api/avisos/suscribir', nuevo.cuerpo);   // el «sigo acá» de cada apertura, sin tipos
    assert.deepEqual([r.tipos, kv.escrituras], [TODOS, []]);
    // destildar ventas en el único que las quería y volver a tildar: arranca de nuevo desde ahora
    await llamar('/api/avisos/suscribir', conTipos(nuevo, { ...TODOS, ventas: false }));
    await kv.put('push:ventas', JSON.stringify({ desde: '2020-01-01T00:00:00Z', ids: ['5'] }));
    kv.escrituras.length = 0;
    await llamar('/api/avisos/suscribir', conTipos(nuevo, TODOS));
    assert.ok(Date.parse(leerKV(kv, 'push:ventas').desde) > desde - 1);
    assert.deepEqual(kv.escrituras.map(e => e.k).sort(), ['push:subs', 'push:ventas']);
    // un segundo dispositivo con ventas no corre el arranque
    await kv.put('push:ventas', JSON.stringify({ desde: '2026-01-01T00:00:00Z', ids: ['5'] }));
    await llamar('/api/avisos/suscribir', conTipos(viejo, TODOS));
    assert.deepEqual(leerKV(kv, 'push:ventas'), { desde: '2026-01-01T00:00:00Z', ids: ['5'] });
  });
});

await testA('cron (ventas): avisa una vez cada compra pagada desde la activación, sin datos de quien compra y solo a quien las pidió', async () => {
  const conVentas = suscriptor(1), soloPreguntas = suscriptor(2);
  const m = { ordenes: [ordenAviso(10, { date_created: hace(60), date_closed: hace(60) })] };
  await conAvisos({ ml: mlNovedades(m) }, async ({ mundo, kv, llamar, vuelta }) => {
    await llamar('/api/avisos/clave');
    await llamar('/api/avisos/suscribir', conTipos(conVentas, { preguntas: false, ventas: true, mensajes: false }));
    await llamar('/api/avisos/suscribir', soloPreguntas.cuerpo);
    let r = await vuelta();
    assert.deepEqual([r.enviados.length, r.escrituras], [0, []], 'lo anterior a activar no se avisa');
    assert.ok(!r.pedidos.some(p => p.includes('/messages/')), 'nadie pidió mensajes: no se consultan');
    m.ordenes = [ordenAviso(11), ordenAviso(12, { pack_id: 2000000000012, order_items: [{ quantity: 2, item: { title: 'Mate' } }] }),
      ordenAviso(13, { pack_id: 2000000000012, total_amount: 5000 }), ordenAviso(14, { status: 'payment_required' }), ...m.ordenes];
    await kv.put('seguimiento', '{}');
    r = await vuelta();
    assert.ok(r.pedidos.every(p => p.startsWith('GET ') || p.startsWith('PUSH ')), 'en MercadoLibre solo se lee');
    assert.equal(textosEnviados(r, soloPreguntas).length, 0);
    const avisos = textosEnviados(r, conVentas);
    assert.deepEqual(avisos.map(a => [a.titulo, a.venta]), [['Venta nueva', '11'], ['Venta nueva', '2000000000012']]);
    assert.match(avisos[0].texto, /Taladro percutor · \$ 45\.000/);
    assert.match(avisos[1].texto, /Mate · 2 u\. · y 1 más · \$ 50\.000/);
    nadaPrivado(JSON.stringify(avisos), 'en el aviso');
    nadaPrivado(fotoKV(kv).replace(/"secreto"/g, ''), 'en el KV');
    nadaPrivado(mundo.registrado.join('\n'), 'en el log');
    assert.deepEqual(leerKV(kv, 'push:ventas').ids, ['11', '2000000000012']);
    assert.ok(!kv.datos.has('seguimiento'), 'el historial se vuelve a pedir');
    r = await vuelta();
    assert.deepEqual([r.enviados.length, r.escrituras], [0, []], 'una sola vez, y sin escribir de más');
    // el pago que se acredita después se avisa recién ahí
    m.ordenes = [ordenAviso(14)];
    assert.equal(textosEnviados(await vuelta(), conVentas).length, 1);
  });
});

await testA('cron (mensajes): lee sin marcar como leído, no guarda ni manda el texto, y avisa cada mensaje una sola vez', async () => {
  const s = suscriptor();
  const viejo = mensajeAviso('v1', { message_date: { created: hace(600) } });
  const m = { charlas: { 2000000000001: [viejo] } };
  await conAvisos({ ml: mlNovedades(m) }, async ({ mundo, kv, llamar, vuelta }) => {
    await llamar('/api/avisos/clave');
    await llamar('/api/avisos/suscribir', conTipos(s, { preguntas: false, ventas: false, mensajes: true }));
    let r = await vuelta();
    assert.equal(r.enviados.length, 0, 'lo anterior a activar no se avisa');
    assert.deepEqual(leerKV(kv, 'push:mensajes').cuentas, { 2000000000001: 1 });
    assert.ok(!r.pedidos.some(p => p.includes('/orders/')));
    r = await vuelta();
    assert.deepEqual([r.enviados.length, r.escrituras], [0, []]);

    m.charlas[2000000000001] = [mensajeAviso('n2'), mensajeAviso('mio', { from: { user_id: 1 } }), mensajeAviso('n1'), viejo];
    r = await vuelta();
    const avisos = textosEnviados(r, s);
    assert.deepEqual(avisos, [{ titulo: 'Mensaje nuevo', texto: 'Te escribieron en una venta. Tocá para leerlo.', tag: 'mensaje-2000000000001', venta: '2000000000001' }]);
    const lecturas = r.pedidos.filter(p => p.includes('/messages/packs/'));
    assert.ok(lecturas.length && lecturas.every(p => p.startsWith('GET ') && p.includes('mark_as_read=false')), 'nunca se marcan como leídos');
    assert.ok(r.pedidos.every(p => p.startsWith('GET ') || p.startsWith('PUSH ')));
    assert.deepEqual(leerKV(kv, 'push:mensajes').ids, ['n2', 'n1']);
    for (const texto of [fotoKV(kv).replace(/"secreto"/g, ''), mundo.registrado.join('\n'), JSON.stringify(avisos)]) assert.doesNotMatch(texto, /Secreta|1155550000|Vivo en/);
    r = await vuelta();
    assert.deepEqual([r.enviados.length, r.escrituras], [0, []]);

    // se leyó y entró otro antes de la vuelta siguiente: la cantidad sin leer es la misma, el mensaje no
    m.charlas[2000000000001] = [mensajeAviso('n3'), mensajeAviso('mio', { from: { user_id: 1 } }), mensajeAviso('n1'), viejo];
    r = await vuelta();
    assert.equal(r.enviados.length, 1);
    // no llegó a ningún dispositivo: queda para la próxima
    m.charlas[2000000000001] = [mensajeAviso('n4')];
    mundo.push = () => 503;
    r = await vuelta();
    assert.ok(!leerKV(kv, 'push:mensajes').ids.includes('n4'));
    mundo.push = () => 201;
    assert.equal((await vuelta()).enviados.length, 1);
    assert.ok(leerKV(kv, 'push:mensajes').ids.includes('n4'));
  });
});

await testA('cron: con 5 dispositivos y de todo a la vez no pasa de los pedidos de un Worker, y lo que no entró sale después', async () => {
  const m = { ordenes: [], charlas: {} };
  await conAvisos({ ml: mlNovedades(m), preguntas: Array.from({ length: 8 }, (_, i) => preguntaML(i + 1)), vence: Date.now() + 10 * 60e3 }, async ({ llamar, vuelta, kv }) => {
    await llamar('/api/avisos/clave');
    for (let n = 1; n <= 5; n++) await llamar('/api/avisos/suscribir', conTipos(suscriptor(n), TODOS));
    m.ordenes = Array.from({ length: 12 }, (_, i) => ordenAviso(100 + i));
    for (let i = 1; i <= 12; i++) m.charlas[2000000000000 + i] = [mensajeAviso(`m${i}`)];
    let total = 0;
    for (let i = 0; i < 12; i++) {
      const r = await vuelta();
      assert.ok(r.pedidos.length <= 45, `${r.pedidos.length} pedidos`);
      assert.ok(r.enviados.length <= 30);
      total += r.enviados.length;
    }
    assert.equal(total, (12 + 12 + 8) * 5, 'cada cosa una vez a cada dispositivo');
    assert.equal(leerKV(kv, 'push:ventas').ids.length, 12);
  });
});

await testA('cron: si falla ventas o mensajes, el resto sigue; el motivo no repite la respuesta de MercadoLibre', async () => {
  const s = suscriptor();
  const m = { fallaVentas: { status: 500, cuerpo: { message: 'boom con COMPRADORSECRETO' } }, charlas: { 2000000000001: [] } };
  await conAvisos({ ml: mlNovedades(m), preguntas: [preguntaML(1)] }, async ({ mundo, kv, llamar, vuelta }) => {
    await llamar('/api/avisos/clave');
    await llamar('/api/avisos/suscribir', conTipos(s, TODOS));
    let r = await vuelta();
    assert.equal(textosEnviados(r, s).length, 1, 'la pregunta sale igual');
    assert.match(kv.datos.get('push:fallo'), /No se pudieron revisar las ventas \(MercadoLibre contestó 500\)/);
    nadaPrivado(kv.datos.get('push:fallo') + mundo.registrado.join('\n'), 'fallo y log');
    m.fallaVentas = null;
    m.fallaSinLeer = { status: 403, cuerpo: { message: 'access_token does not have permission', code: 'PA_UNAUTHORIZED_RESULT_FROM_POLICIES' } };
    await vuelta();
    assert.match(kv.datos.get('push:fallo'), /mensajes/);
    m.fallaSinLeer = null;
    await vuelta();
    assert.ok(!kv.datos.has('push:fallo'));
  });
});

await testA('avisos (Ajustes): tildar o destildar manda la elección; si no se puede, las casillas vuelven', async () => {
  const falla = {};
  const m = montarAvisos({ falla });
  await m.d.activar();
  const casillas = () => ['preguntas', 'ventas', 'mensajes'].map(t => m.$(`avisos-tipo-${t}`).checked);
  assert.deepEqual([m.$('avisos-tipos').hidden, casillas()], [false, [true, true, true]]);
  m.$('avisos-tipo-ventas').checked = false;
  await m.d.elegirTipos();
  assert.deepEqual(m.llamadas.at(-1).cuerpo.tipos, { preguntas: true, ventas: false, mensajes: true });
  assert.deepEqual(casillas(), [true, false, true]);
  falla['/api/avisos/suscribir'] = new Error('sin señal');
  m.$('avisos-tipo-mensajes').checked = false;
  await m.d.elegirTipos();
  assert.deepEqual(casillas(), [true, false, true]);
  assert.match(m.mensaje(), /No se pudo guardar el cambio: sin señal/);
  delete falla['/api/avisos/suscribir'];
  await m.d.desactivar();
  assert.equal(m.$('avisos-tipos').hidden, true);
  const demo = montarAvisos({ demo: true });
  await demo.d.activar();
  demo.$('avisos-tipo-ventas').checked = false;
  await demo.d.elegirTipos();
  assert.deepEqual([demo.pasos, demo.$('avisos-tipo-ventas').checked], [[], false]);
});

await testA('avisos de venta (al tocar): sw.js y la dirección llevan a la venta', async () => {
  const cerrada = montarSW();
  await cerrada.disparar('push', { data: { json: () => ({ titulo: 'Venta nueva', texto: 'x', venta: 2000000000001 }) } });
  assert.equal(cerrada.mostradas[0].data.venta, '2000000000001');
  await cerrada.tocar(cerrada.mostradas[0].data);
  assert.deepEqual(cerrada.abiertas, ['./?venta=2000000000001']);
  const app = ventanaSW('https://app.test/index.html');
  await montarSW([app]).tocar({ venta: '55' });
  assert.deepEqual(app.mensajes, [{ tipo: 'abrir-venta', venta: '55' }]);
  assert.deepEqual(AvisosVY.destinoDeAviso('?demo=1&venta=55'), { venta: '55', resto: '?demo=1' });
});

await testA('ventas: abrir desde un aviso busca la compra, la abre sin enviar nada y conserva lo escrito', async () => {
  const paginas = { 0: { ventas: [ventaF('1')], siguiente: 20 }, 20: { ventas: [ventaF('2', { conversacion: '999' })], siguiente: null } };
  const m = montarVentas(ruta => (ruta.startsWith('/api/ventas?') ? paginas[Number(ruta.split('=')[1])] : charlaF()));
  await m.d.abrirEn('999');
  assert.deepEqual(m.llamadas.map(l => l.ruta), ['/api/ventas?desde=0', '/api/ventas?desde=20', '/api/ventas/999/mensajes']);
  assert.equal(m.$('ventas').abierto, true);
  m.$('ventas').open = true;
  m.escribir('a medio escribir');
  await m.d.abrirEn('999');   // otro aviso de la misma: solo relee
  assert.equal(m.llamadas.at(-1).ruta, '/api/ventas/999/mensajes');
  assert.equal(m.$('ventas-texto').value, 'a medio escribir');
  assert.deepEqual(m.posts(), []);
  const no = montarVentas(ruta => paginas[Number(ruta.split('=')[1])]);
  await no.d.abrirEn('123');
  assert.match(no.aviso('ventas-aviso'), /No encontré la venta del aviso/);
  await no.d.abrirEn('<script>');
  assert.equal(no.llamadas.length, 2);
});

/* ---------- cambiar las fotos de una publicación ya publicada ---------- */

const FotosPublicadas = createRequire(import.meta.url)('../fotos-pub.js');

/** El Worker real contra un ML de mentira que anota método, ruta y cuerpo de cada pedido. */
async function conWorkerML(responder, fn) {
  const { default: worker } = await import('./worker.js');
  const kv = fakeKV(), pedidos = [], original = globalThis.fetch, log = console.log;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const cuerpo = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    pedidos.push({ metodo: init.method || 'GET', ruta: u.pathname + u.search, cuerpo });
    const r = responder(u, init, cuerpo) || { status: 404, cuerpo: { message: 'no simulada' } };
    return new Response(JSON.stringify(r.cuerpo), { status: r.status });
  };
  console.log = () => {};
  try {
    await kv.put('ml:tokens', JSON.stringify({ access_token: 't', refresh_token: 'r', user_id: 1, vence: Date.now() + 3600e3 }));
    const llamar = async (ruta, cuerpo, metodo) => {
      const r = await worker.fetch(new Request(`https://w.test${ruta}`, { method: metodo || (cuerpo ? 'POST' : 'GET'), body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        headers: { origin: 'http://localhost:5610', 'x-clave': 'secreto', 'content-type': 'application/json' } }), { KV: kv, APP_SECRET: 'secreto' });
      return { status: r.status, ...(await r.json()) };
    };
    await fn({ llamar, pedidos, kv });
  } finally { globalThis.fetch = original; console.log = log; }
}

await testA('Worker (fotos): leer no escribe; subir no toca publicaciones; el PUT lleva la lista entera y nunca vacía', async () => {
  const foto = id => ({ id, url: `http://x/${id}.jpg`, secure_url: `https://x/${id}.jpg` });
  await conWorkerML(u => {
    if (u.pathname === '/items') return { status: 200, cuerpo: u.searchParams.get('ids').split(',').map(id => ({ code: 200, body: { id, category_id: 'MLA5232', pictures: [foto(`f-${id}`)] } })) };
    if (u.pathname === '/categories/MLA5232') return { status: 200, cuerpo: { settings: { max_pictures_per_item: 12 } } };
    if (u.pathname === '/pictures/items/upload') return { status: 201, cuerpo: { id: 'nueva-1' } };
    if (u.pathname.startsWith('/items/')) return { status: 200, cuerpo: { status: 'active' } };
  }, async ({ llamar, pedidos }) => {
    let r = await llamar('/api/fotos?ids=MLA100000001,MLA100000002');
    assert.deepEqual([r.max, r.items.MLA100000002], [12, [{ id: 'f-MLA100000002', url: 'https://x/f-MLA100000002.jpg' }]]);
    assert.ok(pedidos.every(p => p.metodo === 'GET'));
    for (const malo of ['', 'x', 'MLA100000001,otra', Array.from({ length: 41 }, (_, i) => `MLA${100000000 + i}`).join(',')]) {
      assert.equal((await llamar(`/api/fotos?ids=${malo}`)).status, 400, malo.slice(0, 30));
    }
    pedidos.length = 0;
    r = await llamar('/api/fotos/subir', { dataUrl: 'data:image/jpeg;base64,AAAA' });
    assert.equal(r.id, 'nueva-1');
    assert.deepEqual(pedidos.map(p => `${p.metodo} ${p.ruta}`), ['POST /pictures/items/upload']);
    pedidos.length = 0;
    assert.equal((await llamar('/api/fotos/subir', { dataUrl: 'https://otra/foto.jpg' })).status, 400);
    for (const fotos of [[], undefined, 'a-1', ['aaa', 'aaa'], ['aaa', ''], [{ source: 'http://x' }], Array.from({ length: 25 }, (_, i) => `foto-${i}`)]) {
      assert.equal((await llamar('/api/publicaciones/MLA100000001', { accion: 'fotos', fotos })).status, 400, JSON.stringify(fotos));
    }
    assert.deepEqual(pedidos, [], 'con una lista mala no se manda nada');
    r = await llamar('/api/publicaciones/MLA100000001', { accion: 'fotos', fotos: ['nueva-1', 'f-MLA100000001'] });
    assert.equal(r.status, 200);
    assert.deepEqual(pedidos.map(p => [p.metodo, p.ruta, p.cuerpo]), [['PUT', '/items/MLA100000001', { pictures: [{ id: 'nueva-1' }, { id: 'f-MLA100000001' }] }]]);
  });
});

const dosColores = [{ id: 'MLA1', talle: '40', color: 'Rojo' }, { id: 'MLA2', talle: '41', color: 'Rojo' }, { id: 'MLA3', talle: '40', color: 'Azul' }];
const fotosDe = (...ids) => ids.map(id => ({ id, url: `https://x/${id}.jpg` }));

/** El diálogo real de fotos con un DOM mínimo, una API que anota y un editor de mentira. */
function montarFotos({ items = talles3, porItem, max = 10, falla = {}, alcance = 'todos', retener = {} } = {}) {
  const els = new Map();
  const crear = tag => ({ tag, hijos: [], textContent: '', className: '', hidden: false, disabled: false, replaceChildren(...h) { this.hijos = h; }, append(...h) { this.hijos.push(...h); }, setAttribute() {} });
  const $ = id => { if (!els.has(id)) els.set(id, Object.assign(crear('x'), { value: '', open: false, showModal() { this.open = true; }, close() { this.open = false; } })); return els.get(id); };
  const llamadas = [], toasts = [], editores = [], miniaturas = [];
  const pub = { reg: { id: 'A' }, ficha: { publicacion: { talles: [{ talle: '40', fotos: [0] }] } }, ocupado: false };
  let subidas = 0, leidas = null;
  const api = async (ruta, cuerpo, metodo) => {
    llamadas.push({ ruta, cuerpo, metodo });
    await retener[ruta];
    const motivo = falla[ruta];
    if (motivo) throw motivo instanceof Error ? motivo : new Error(motivo);
    if (ruta.startsWith('/api/fotos?')) return leidas || { items: porItem || Object.fromEntries(items.map(i => [i.id, fotosDe('p1', 'p2')])), max, fallaron: [] };
    if (ruta === '/api/fotos/subir') return { id: `sub-${++subidas}` };
    return { ok: true };
  };
  const d = FotosPublicadas.crearFotosPublicadas({ $, crear, api, toast: t => toasts.push(t), pub, items: () => items, alcancePanel: () => alcance,
    rotuloDe: v => [v.talle, v.color].filter(Boolean).join(' · '), opcion: (text, value) => ({ text, value }),
    escalar: async url => { if (url === 'rota') throw new Error('rota'); return { dataUrl: `data:image/jpeg,${url}` }; },
    bajarFoto: async url => `data:image/jpeg,bajada-${url.split('/').pop()}`, urlDe: a => a, soltarUrl() {},
    abrirEditor: async (i, destino) => editores.push({ i, destino }),
    aplicarEnCadaItem: front.aplicarEnCadaItem, textoResultado: front.textoResultado, alGuardar: (...a) => miniaturas.push(a) });
  const urls = id => $(id).hijos.map(li => li.hijos[0].src.replace(/^.*\//, '').replace(/\.jpg$/, ''));
  const escrituras = () => llamadas.filter(l => l.cuerpo !== undefined || l.metodo);
  const puts = () => llamadas.filter(l => l.ruta.startsWith('/api/publicaciones/')).map(l => [l.ruta.split('/').pop(), l.cuerpo.fotos]);
  const aviso = () => $('fotospub-aviso').hijos[0]?.textContent || '';
  return { porItem: (items, fallaron = []) => { leidas = { items, max, fallaron }; }, d, $, llamadas, toasts, editores, miniaturas, pub, urls, escrituras, puts, aviso, lista: () => urls('fotospub-lista'), alcance: () => $('fotospub-alcance').value };
}

test('fotos: a cuáles se pueden aplicar, y de entrada nunca a todos los colores', () => {
  const rotulo = i => [i.talle, i.color].filter(Boolean).join(' · ');
  const a = FotosPublicadas.alcancesDeFotos(dosColores, rotulo);
  assert.deepEqual(a.map(x => [x.clave, x.ids.length]), [['todos', 3], ['color:Rojo', 2], ['color:Azul', 1], ['MLA1', 1], ['MLA2', 1], ['MLA3', 1]]);
  assert.equal(FotosPublicadas.alcanceInicial(a, dosColores, 'todos'), 'color:Rojo');
  assert.equal(FotosPublicadas.alcanceInicial(a, dosColores, 'MLA3'), 'MLA3');
  assert.equal(FotosPublicadas.alcanceInicial(FotosPublicadas.alcancesDeFotos(talles3, rotulo), talles3, 'todos'), 'todos');
  const soloColor = [{ id: 'MLA1', color: 'Rojo' }, { id: 'MLA2', color: 'Azul' }];
  const b = FotosPublicadas.alcancesDeFotos(soloColor, rotulo);
  assert.deepEqual(b.map(x => x.clave), ['todos', 'MLA1', 'MLA2']);
  assert.equal(FotosPublicadas.alcanceInicial(b, soloColor, 'todos'), 'MLA1');
});

await testA('fotos: abrir, reordenar, sacar, agregar y revisar no escriben nada; «Sí» sube las nuevas y recién después cambia, una por una', async () => {
  const m = montarFotos();
  await m.d.abrir();
  assert.deepEqual([m.lista(), m.alcance(), m.$('fotospub-revisar').disabled], [['p1', 'p2'], 'todos', true]);
  await m.d.enviar();   // sin revisar no hay nada que mandar
  m.d.mover(1, 0);
  await m.d.agregar(['n.jpg', 'rota']);
  assert.match(m.aviso(), /Una foto no se pudo leer/);
  m.d.revisar();
  assert.deepEqual([m.$('fotospub-confirmar').hidden, m.urls('fotospub-como-quedan')], [false, ['p2', 'p1', 'jpeg,n']]);
  assert.match(m.$('fotospub-para').textContent, /Así van a quedar en: 40, 41, 42\./);
  assert.deepEqual(m.escrituras(), []);
  m.d.volver();
  await m.d.enviar();
  assert.deepEqual(m.escrituras(), [], 'volver anula la confirmación');
  m.d.revisar();
  await Promise.all([m.d.enviar(), m.d.enviar()]);
  const rutas = m.llamadas.filter(l => l.cuerpo !== undefined && !l.ruta.startsWith('/api/registros')).map(l => l.ruta);
  assert.deepEqual(rutas, ['/api/fotos/subir', '/api/publicaciones/MLA1', '/api/publicaciones/MLA2', '/api/publicaciones/MLA3'], 'una sola vez, subir antes que cambiar');
  assert.deepEqual(m.puts()[0][1], ['p2', 'p1', 'sub-1']);
  assert.match(m.aviso(), /Fotos cambiadas en los 3 talles\./);
  assert.deepEqual([m.pub.ocupado, m.d.sinGuardar(), m.$('fotospub-revisar').disabled], [false, false, true]);
  const reg = m.llamadas.find(l => l.metodo === 'PUT');
  assert.equal(reg.ruta, '/api/registros/A');
  assert.deepEqual([reg.cuerpo.fotos.map(f => f.id), reg.cuerpo.publicacion.talles], [['p2', 'p1', 'sub-1'], [{ talle: '40' }]]);
  assert.deepEqual(m.miniaturas, [['A', 'https://x/p2.jpg']]);
  m.d.cerrar();
  assert.equal(m.$('fotospub').open, false);
});

await testA('fotos: si una subida falla no se cambia ninguna publicación, y al reintentar no se sube dos veces lo que ya subió', async () => {
  const falla = {};
  const m = montarFotos({ falla });
  await m.d.abrir();
  await m.d.agregar(['a', 'b']);
  m.d.revisar();
  let n = 0;
  Object.defineProperty(falla, '/api/fotos/subir', { get: () => (++n === 2 ? 'se cortó' : undefined), configurable: true });
  await m.d.enviar();
  assert.deepEqual(m.puts(), []);
  assert.match(m.aviso(), /No se pudo subir la foto 4: se cortó\. No se cambió ninguna publicación/);
  assert.equal(m.pub.ocupado, false);
  m.d.revisar();
  await m.d.enviar();
  assert.equal(m.llamadas.filter(l => l.ruta === '/api/fotos/subir').length, 3, 'a (1), b falla (2), b otra vez (3)');
  assert.deepEqual(m.puts().map(p => p[1]), Array(3).fill(['p1', 'p2', 'sub-1', 'sub-2']));
});

await testA('fotos: nunca queda sin fotos, ni sacando ni con una respuesta vacía', async () => {
  const m = montarFotos();
  await m.d.abrir();
  m.d.sacar(0);
  m.d.sacar(0);
  assert.deepEqual(m.lista(), ['p2']);
  assert.match(m.aviso(), /no puede quedar sin fotos/);
  assert.equal(m.$('fotospub-lista').hijos[0].hijos[2].hijos[4].disabled, true);
  const vacia = montarFotos({ porItem: { MLA1: [], MLA2: [], MLA3: [] } });
  await vacia.d.abrir();
  vacia.d.revisar();
  await vacia.d.enviar();
  assert.deepEqual(vacia.escrituras(), []);
  assert.match(vacia.aviso(), /ninguna foto/);
  const caida = montarFotos({ falla: { '/api/fotos?ids=MLA1,MLA2,MLA3': 'sin señal' } });
  await caida.d.abrir();
  caida.d.revisar();
  await caida.d.enviar();
  assert.deepEqual([caida.escrituras(), /No se pudieron traer las fotos: sin señal/.test(caida.aviso())], [[], true]);
});

await testA('fotos: con colores va solo al color elegido; con «Todas» avisa que se igualan; lo que ya está igual no se manda; se dice cuál falló', async () => {
  const porItem = { MLA1: fotosDe('r1', 'r2'), MLA2: fotosDe('r1', 'r2'), MLA3: fotosDe('a1') };
  const m = montarFotos({ items: dosColores, porItem });
  await m.d.abrir();
  assert.deepEqual([m.alcance(), m.lista(), m.$('fotospub-distintas').hidden], ['color:Rojo', ['r1', 'r2'], true]);
  m.d.mover(1, 0);
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual(m.puts().map(p => p[0]), ['MLA1', 'MLA2'], 'el azul no se toca');
  assert.ok(!m.llamadas.some(l => l.metodo === 'PUT' && l.cuerpo.fotos), 'el borrador no cambia si no las tienen todas');
  // elegir el azul muestra las del azul
  m.$('fotospub-alcance').value = 'color:Azul';
  m.d.alCambiarAlcance();
  assert.deepEqual(m.lista(), ['a1']);
  m.$('fotospub-alcance').value = 'todos';
  m.d.alCambiarAlcance();
  assert.deepEqual([m.lista(), m.$('fotospub-distintas').hidden], [['r2', 'r1'], false]);
  m.llamadas.length = 0;
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual(m.puts(), [['MLA3', ['r2', 'r1']]], 'a los rojos no hace falta');

  const falla = montarFotos({ falla: { '/api/publicaciones/MLA2': 'ML dijo que no' } });
  await falla.d.abrir();
  falla.d.mover(0, 1);
  falla.d.revisar();
  await falla.d.enviar();
  assert.equal(falla.puts().length, 3);
  assert.match(falla.aviso(), /Fotos cambiadas en 2 de 3 talles\. No se pudo en: 41 \(ML dijo que no\)/);
  assert.equal(falla.$('fotospub-revisar').disabled, false, 'se puede reintentar la que faltó');
  falla.llamadas.length = 0;
  falla.d.revisar();
  await falla.d.enviar();
  assert.deepEqual(falla.puts().map(p => p[0]), ['MLA2']);
});

await testA('fotos: cambiar a cuáles va con cambios a medias no los pisa', async () => {
  const m = montarFotos({ items: dosColores, porItem: { MLA1: fotosDe('r1', 'r2'), MLA2: fotosDe('r1', 'r2'), MLA3: fotosDe('a1') } });
  await m.d.abrir();
  m.d.sacar(1);
  m.$('fotospub-alcance').value = 'MLA3';
  m.d.alCambiarAlcance();
  assert.deepEqual(m.lista(), ['r1']);
  assert.match(m.aviso(), /como las venías armando/);
});

await testA('fotos: recortar baja la foto y abre el editor en 1:1; sin cambios conserva su id, editada se sube', async () => {
  const m = montarFotos();
  await m.d.abrir();
  await m.d.recortar(1);
  const { i, destino } = m.editores[0];
  assert.deepEqual([i, destino.aspecto, destino.fotos()[1].dataUrl], [1, '1', 'data:image/jpeg,bajada-p2.jpg']);
  assert.equal(m.$('fotospub-revisar').disabled, true, 'bajarla no es un cambio');
  assert.equal(m.d.sinGuardar(), false);
  const f = destino.fotos()[1];
  Object.assign(f, { original: f.dataUrl, dataUrl: 'data:image/jpeg,recortada' });   // lo que hace el editor al aplicar
  delete f.id;
  destino.cambiaron();
  assert.deepEqual([m.$('fotospub-revisar').disabled, m.d.sinGuardar()], [false, true]);
  Object.assign(f, { dataUrl: f.original });   // «volver a la original»: vuelve a ser la que ya estaba
  destino.cambiaron();
  assert.equal(m.d.sinGuardar(), false);
  f.dataUrl = 'data:image/jpeg,recortada';
  destino.cambiaron();
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual(m.llamadas.find(l => l.ruta === '/api/fotos/subir').cuerpo, { dataUrl: 'data:image/jpeg,recortada' });
  assert.deepEqual(m.puts()[0][1], ['p1', 'sub-1']);
});

await testA('fotos: cerrar o «atrás» con cambios avisa antes de descartar, y mientras envía no se cierra', async () => {
  let soltar;
  const m = montarFotos({ retener: { '/api/publicaciones/MLA1': new Promise(r => { soltar = r; }) } });
  await m.d.abrir();
  m.d.mover(0, 1);
  m.d.revisar();
  let frenado = 0;
  const evento = { preventDefault: () => { frenado++; } };
  m.d.alCancelar(evento);   // con la confirmación a la vista vuelve a editar
  assert.deepEqual([frenado, m.$('fotospub-confirmar').hidden], [1, true]);
  m.d.cerrar();
  assert.equal(m.$('fotospub').open, true);
  assert.match(m.aviso(), /sin enviar/);
  m.d.revisar();
  const yendo = m.d.enviar();
  await tick();
  m.d.cerrar();
  m.d.alCancelar(evento);
  m.d.mover(0, 1);
  assert.deepEqual([m.$('fotospub').open, frenado, m.pub.ocupado, m.d.sinGuardar()], [true, 2, true, true]);
  soltar();
  await yendo;
  m.d.cerrar();
  assert.equal(m.$('fotospub').open, false);
  const otra = montarFotos();
  await otra.d.abrir();
  otra.d.mover(0, 1);
  otra.d.cerrar();
  otra.d.cerrar();
  assert.deepEqual([otra.$('fotospub').open, otra.escrituras()], [false, []]);
});

await testA('editor: sobre las fotos de lo publicado edita esa lista, no la de la publicación nueva, y no deja sacar la única', async () => {
  const m = await montarEditor();
  const lista = [{ id: 'x', dataUrl: 'data:image/jpeg;fake,1200x675' }];
  let cambios = 0;
  await m.abrirEditor(0, { fotos: () => lista, aspecto: '1', cambiaron: () => { cambios++; } });
  assert.deepEqual([m.editor.aspecto, m.$('editor-sacar').disabled], [1, true]);
  m.tocar('editor-sacar');
  assert.equal(lista.length, 1);
  m.tocar('editor-aplicar');
  assert.deepEqual([cambios, lista[0].dataUrl, lista[0].id, m.estado.fotos], [1, 'data:image/jpeg;fake,675x675', undefined, [{ dataUrl: m.original, id: 'p1' }]]);
  await m.abrirEditor(0);   // sin destino vuelve a ser la publicación nueva
  assert.equal(m.editor.destino, null);
});

test('fotos de lo publicado: está cableado en index.html, app.js y sw.js, y no toca el DOM ni la red por su cuenta', () => {
  const lee = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  const html = lee('../index.html'), fuente = lee('../fotos-pub.js');
  for (const id of new Set([...fuente.matchAll(/\$\('(fotospub[\w-]*)'/g)].map(x => x[1]).concat('pub-fotos', 'fotospub-cerrar', 'fotospub-archivos'))) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.ok(html.indexOf('src="fotos-pub.js') > 0 && html.indexOf('src="fotos-pub.js') < html.indexOf('src="app.js'));
  assert.match(lee('../sw.js'), /'fotos-pub\.js\?v=\d+'/);
  assert.equal(fuenteApp.match(/fotosPublicadas\.enviar/g).length, 1);
  assert.match(fuenteApp, /\$\('fotospub'\)\.addEventListener\('cancel', fotosPublicadas\.alCancelar\);/);
  assert.match(fuenteApp, /extras: \{[^}]*fotosPublicadas\.sinGuardar\(\)/);
  assert.doesNotMatch(fuente, /\bdocument\b|\bfetch\(|\bwindow\./);
});

/* ---------- precio y stock talle por talle ---------- */

const PorTalle = createRequire(import.meta.url)('../por-talle.js');

/** La tabla real con un DOM mínimo y una API que anota. `responde(id, cuerpo)` puede devolver otra cosa o un Error. */
function montarTalles({ responde = () => null, segFalla = false, estados = [], retener = {} } = {}) {
  const els = new Map();
  const crear = tag => ({ tag, hijos: [], textContent: '', className: '', hidden: false, disabled: false, value: '', replaceChildren(...h) { this.hijos = h; }, append(...h) { this.hijos.push(...h); }, setAttribute() {} });
  const botonesPanel = [{ disabled: false }, { disabled: false }];
  const $ = id => { if (!els.has(id)) els.set(id, Object.assign(crear('x'), { open: false, querySelectorAll: () => botonesPanel })); return els.get(id); };
  const llamadas = [], toasts = [], cambiados = [];
  const pub = { reg: { id: 'A' }, seg: null, ocupado: false };
  const historialVista = { registros: [], seguimiento: {} };
  const seg = () => ({ mlId: 'MLA1', estado: 'activa', talles: talles3.map((t, i) => ({ ...t, precio: 1000 * (i + 1), disponibles: i + 1, estado: estados[i] || 'activa' })) });
  let caido = segFalla;
  const api = async (ruta, cuerpo) => {
    if (ruta.startsWith('/api/seguimiento')) { llamadas.push(ruta); if (caido) throw new Error('sin señal'); return { registros: { A: seg() } }; }
    const id = ruta.split('/').pop();
    llamadas.push([id, cuerpo]);
    await retener[id];
    const r = responde(id, cuerpo);
    if (r instanceof Error) throw r;
    return r || { estado: 'activa', precio: cuerpo.precio ?? null, cantidad: cuerpo.stock ?? null };
  };
  const d = PorTalle.crearPorTalle({ $, crear, api, toast: t => toasts.push(t), pesos: n => `$${n}`, miles: n => String(Number(n)), pub,
    items: () => talles3.map(t => ({ ...t })), rotuloDe: v => `Talle ${v.talle}`, ESTADOS: { activa: 'Activa', finalizada: 'Finalizada' }, historialVista,
    alCambiar: (...a) => cambiados.push(a), repintarPanel() {} });
  const entrada = (i, campo) => $('portalle-filas').hijos[i].hijos[2].hijos[campo === 'precio' ? 0 : 1].hijos[1];
  const escribir = (i, campo, valor) => { const e = entrada(i, campo); e.value = valor; e.oninput(); };
  const puts = () => llamadas.filter(Array.isArray).map(([id, c]) => [id, c.accion, c.precio ?? c.stock]);
  const resumen = () => $('portalle-resumen').hijos.map(li => li.textContent);
  const aviso = () => $('portalle-aviso').hijos[0]?.textContent || '';
  return { d, $, pub, historialVista, llamadas, puts, entrada, escribir, resumen, aviso, toasts, cambiados, botonesPanel, vuelve: () => { caido = false; } };
}

test('talle por talle: solo cuenta lo que cambió; vacío o igual no es un cambio y el stock cero se rechaza', () => {
  const fila = (id, precio, stock, p = '', s = '') => ({ id, rotulo: id, precio, stock, escrito: { precio: p, stock: s } });
  const r = PorTalle.cambiosDeFilas([fila('a', 1000, 2, '1000', '2'), fila('b', 1000, 2, '1.500', ''), fila('c', null, 0, '', '4')]);
  assert.deepEqual(r.cambios.map(c => [c.id, c.campo, c.antes, c.despues]), [['b', 'precio', 1000, 1500], ['c', 'stock', 0, 4]]);
  for (const malo of [fila('a', 1000, 2, '0'), fila('a', 1000, 2, '', '0')]) {
    const m = PorTalle.cambiosDeFilas([fila('b', 1, 1, '2'), malo]);
    assert.deepEqual([m.cambios, !!m.error], [[], true], 'con un valor malo no sale ninguno');
  }
});

await testA('talle por talle: muestra lo de hoy; escribir y revisar no envían; «Sí» manda solo lo cambiado, de a uno y una sola vez', async () => {
  const m = montarTalles();
  await m.d.cargar();
  assert.deepEqual(m.llamadas, ['/api/seguimiento?forzar=1']);
  assert.deepEqual([0, 1, 2].map(i => [m.entrada(i, 'precio').value, m.entrada(i, 'stock').value]), [['1000', '1'], ['2000', '2'], ['3000', '3']]);
  assert.deepEqual([m.d.sinGuardar(), m.$('portalle-revisar').disabled], [false, true]);
  await m.d.enviar();
  m.escribir(0, 'precio', '1.500');
  m.escribir(2, 'stock', '9');
  m.escribir(1, 'stock', '2');
  assert.equal(m.d.sinGuardar(), true);
  m.d.revisar();
  assert.deepEqual(m.resumen(), ['Talle 40: precio $1000 → $1500', 'Talle 42: stock 3 u. → 9 u.']);
  assert.deepEqual(m.puts(), []);
  m.escribir(0, 'precio', '1600');   // cambiar algo anula el resumen
  await m.d.enviar();
  assert.deepEqual([m.puts(), m.$('portalle-confirmar').hidden], [[], true]);
  m.d.revisar();
  await Promise.all([m.d.enviar(), m.d.enviar()]);
  assert.deepEqual(m.puts(), [['MLA1', 'precio', 1600], ['MLA3', 'stock', 9]]);
  assert.match(m.aviso(), /Los 2 cambios quedaron hechos/);
  assert.deepEqual([m.d.sinGuardar(), m.pub.ocupado, m.botonesPanel.some(b => b.disabled)], [false, false, false]);
  assert.deepEqual(m.cambiados, [['A', [{ id: 'MLA1', campo: 'precio', valor: 1600, estado: 'activa' }, { id: 'MLA3', campo: 'stock', valor: 9, estado: 'activa' }]]]);
  await m.d.enviar();
  m.d.revisar();
  assert.match(m.aviso(), /No hay ningún cambio/);
  assert.equal(m.puts().length, 2);
});

await testA('talle por talle: si uno falla los demás siguen, se dice cuál, lo suyo queda escrito y se reintenta solo eso', async () => {
  let falla = true;
  const m = montarTalles({ responde: (id, c) => (falla && id === 'MLA2' ? new Error('ML rechazó el cambio.') : falla && id === 'MLA3' ? { estado: 'activa', precio: 3000 } : null) });
  await m.d.cargar();
  for (let i = 0; i < 3; i++) m.escribir(i, 'precio', '5000');
  m.d.revisar();
  await m.d.enviar();
  assert.equal(m.puts().length, 3);
  assert.match(m.aviso(), /Se hicieron 1 de 3\. Falló: Talle 41, precio \(ML rechazó el cambio\); Talle 42, precio \(MercadoLibre no lo tomó: quedó en \$3000\)\./);
  assert.deepEqual([m.entrada(1, 'precio').value, m.d.sinGuardar()], ['5000', true]);
  falla = false;
  m.llamadas.length = 0;
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual(m.puts(), [['MLA2', 'precio', 5000], ['MLA3', 'precio', 5000]]);
});

await testA('talle por talle: no pisa lo escrito al refrescar, bloquea mientras envía y no arranca con otro cambio en marcha', async () => {
  let soltar;
  const m = montarTalles({ retener: { MLA1: new Promise(r => { soltar = r; }) }, estados: ['activa', 'activa', 'finalizada'] });
  await m.d.cargar();
  assert.equal(m.entrada(2, 'precio').disabled, true, 'la cerrada no se edita');
  m.escribir(0, 'precio', '1111');
  m.historialVista.seguimiento.A.talles[0].precio = 4000;
  m.historialVista.seguimiento.A.talles[1].precio = 4000;
  m.d.refrescar();
  assert.deepEqual([m.entrada(0, 'precio').value, m.entrada(1, 'precio').value], ['1111', '4000']);
  m.d.revisar();
  assert.deepEqual(m.resumen(), ['Talle 40: precio $4000 → $1111']);
  m.pub.ocupado = true;
  await m.d.enviar();
  assert.deepEqual(m.puts(), []);
  m.pub.ocupado = false;
  const yendo = m.d.enviar();
  await tick();
  assert.deepEqual([m.pub.ocupado, m.botonesPanel.every(b => b.disabled), m.entrada(1, 'precio').disabled], [true, true, true]);
  m.d.reiniciar();   // un panel que se reabre mientras envía no borra la tabla
  assert.equal(m.$('portalle-filas').hijos.length, 3);
  soltar();
  await yendo;
  m.d.reiniciar();
  assert.deepEqual([m.$('portalle-filas').hijos.length, m.d.sinGuardar(), m.$('portalle').open], [0, false, false]);
});

await testA('talle por talle: si no se puede traer cómo está cada uno, no se puede editar ni enviar; «Reintentar» anda', async () => {
  const m = montarTalles({ segFalla: true });
  await m.d.cargar();
  assert.match(m.aviso(), /sin señal/);
  assert.deepEqual([m.$('portalle-filas').hijos.length, m.$('portalle-revisar').hidden, m.$('portalle-actualizar').hidden], [0, true, false]);
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual(m.puts(), []);
  m.vuelve();
  await m.d.cargar();
  assert.equal(m.$('portalle-filas').hijos.length, 3);
});

await testA('talle por talle con el panel real: cuenta como sin guardar, «Aplicar a» sigue igual y los campos de arriba reflejan al principal', async () => {
  let pendiente = false;
  const avisados = [];
  const els = montarPanel({ fichas: { A: fichaA() } });
  const panel = crearPanelPublicacion({ pub: els.pub, $: els.$, api: async () => ({}), toast() {}, miles: n => (Number(n) > 0 ? String(n) : ''), ESTADOS: {},
    historialVista: els.historialVista, cargarSeguimiento: async () => {}, dibujarTalles() {}, dibujarHistorial() {}, dibujarPreguntas() {},
    rotuloDe: v => v.talle, opcion: (text, value) => ({ text, value }), idsDeAlcance: front.idsDeAlcance, aplicarEnCadaItem: front.aplicarEnCadaItem, textoResultado: front.textoResultado,
    extras: { alAbrir: r => avisados.push(['abrir', r.id]), alCambiar: () => avisados.push(['cambiar']), sinGuardar: () => pendiente } });
  els.historialVista.seguimiento.A = segA();
  await panel.abrir(regA);
  await tick();
  assert.equal(panel.sinGuardar(), false);
  pendiente = true;
  assert.equal(panel.sinGuardar(), true);
  pendiente = false;
  panel.reflejar([{ id: 'MLA2', campo: 'precio', valor: 9 }]);
  assert.equal(els.$('pub-precio').value, '1000', 'otro talle no mueve el de arriba');
  panel.reflejar([{ id: 'MLA1', campo: 'precio', valor: 1700 }, { id: 'MLA1', campo: 'stock', valor: 8 }]);
  assert.deepEqual([els.$('pub-precio').value, els.$('pub-stock').value, panel.sinGuardar()], ['1700', '8', false]);
  els.$('pub-precio').value = '1234';
  panel.reflejar([{ id: 'MLA1', campo: 'precio', valor: 1800 }]);
  assert.equal(els.$('pub-precio').value, '1234', 'lo escrito no se pisa');
  await panel.accion('pausar');
  assert.deepEqual(avisados, [['abrir', 'A'], ['cambiar']]);
});

test('talle por talle: está cableado en index.html, app.js y sw.js, y no toca el DOM ni la red por su cuenta', () => {
  const lee = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  const html = lee('../index.html'), fuente = lee('../por-talle.js');
  for (const id of new Set([...fuente.matchAll(/\$\('(portalle[\w-]*)'/g)].map(x => x[1]).concat('portalle'))) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.ok(html.indexOf('src="por-talle.js') > 0 && html.indexOf('src="por-talle.js') < html.indexOf('src="app.js'));
  assert.match(lee('../sw.js'), /'por-talle\.js\?v=\d+'/);
  assert.equal(fuenteApp.match(/porTalle\.enviar/g).length, 1);
  assert.doesNotMatch(fuente, /pub-alcance|\bdocument\b|\bfetch\(|\bwindow\./);
});

/* ---------- costos de lo publicado, desde el panel ---------- */

await testA('panel (costos): se cargan de la ficha, se guardan solo en el registro (nada a MercadoLibre) y los usa «Ventas»', async () => {
  const ficha = { ...fichaA(), publicacion: { titulo: 'Zapas A', precio: 1000, descripcion: 'vieja A', envio: 'me2', costo: 0, costoEnvio: 0 } };
  const m = montarPanel({ fichas: { A: ficha } });
  await abrirCon(m, regA, segA());
  assert.deepEqual([m.$('pub-costo').value, m.$('pub-costo-envio').value, m.$('pub-costo-envio-caja').hidden, m.panel.sinGuardar()], ['', '', false, false]);
  m.$('pub-costo').value = '12.500,50';
  m.$('pub-costo-envio').value = '900';
  assert.equal(m.panel.sinGuardar(), true);
  m.llamadas.length = 0;
  await m.panel.guardarCostos();
  assert.deepEqual(m.llamadas.map(l => [l.metodo, l.ruta]), [['PUT', '/api/registros/A']]);
  assert.deepEqual(m.llamadas[0].cuerpo, { publicacion: { titulo: 'Zapas A', precio: 1000, descripcion: 'vieja A', envio: 'me2', costo: 12500.5, costoEnvio: 900 } });
  assert.deepEqual([m.panel.sinGuardar(), m.pub.ocupado], [false, false]);
  assert.match(m.toasts.at(-1), /Costos guardados/);
  // cambiar la descripción después no pisa los costos recién guardados
  m.$('pub-descripcion').value = 'otra';
  await m.panel.accion('descripcion', { descripcion: 'otra' });
  assert.equal(m.borradores().at(-1).cuerpo.publicacion.costo, 12500.5);
  assert.equal(resumenRegistro({ id: 'A', publicacion: m.borradores().at(-1).cuerpo.publicacion }).costos.costo, 12500.5);
});

await testA('panel (costos): un monto mal escrito o sin la ficha no se guarda; con retiro no se pide envío; lo escrito no se pisa', async () => {
  const m = montarPanel({ fichas: { A: { ...fichaA(), publicacion: { envio: 'retiro', costo: 5000, costoEnvio: 300 } } } });
  const soltar = m.retener('ficha:A');
  await abrirCon(m, regA, segA());
  await m.panel.guardarCostos();
  assert.match(m.toasts.at(-1), /Todavía no cargó/);
  m.$('pub-costo').value = '77';
  soltar();
  await tick();
  assert.deepEqual([m.$('pub-costo').value, m.$('pub-costo-envio').value, m.$('pub-costo-envio-caja').hidden, m.$('pub-costo-retiro').hidden], ['77', '300', true, false]);
  assert.equal(m.panel.sinGuardar(), true);
  m.llamadas.length = 0;
  m.$('pub-costo').value = '1,2,3';
  await m.panel.guardarCostos();
  assert.deepEqual(m.llamadas, []);
  assert.match(m.toasts.at(-1), /monto válido/);
  // otra publicación arranca con los campos vacíos, no con los de la anterior
  const dos = montarPanel({ fichas: { A: { ...fichaA(), publicacion: { costo: 10 } } }, fichaCaida: false });
  await abrirCon(dos, regA, segA());
  assert.equal(dos.$('pub-costo').value, '10');
  const espera = dos.retener('ficha:B');
  await abrirCon(dos, regB);
  assert.deepEqual([dos.$('pub-costo').value, dos.panel.sinGuardar()], ['', false]);
  espera();
});

test('panel (costos): está cableado y el botón no llama a MercadoLibre', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['pub-costo', 'pub-costo-envio', 'pub-costo-envio-caja', 'pub-costo-retiro', 'pub-costos-guardar']) assert.equal(html.split(`id="${id}"`).length, 2, id);
  assert.match(fuenteApp, /\$\('pub-costos-guardar'\)\.addEventListener\('click', panel\.guardarCostos\);/);
  assert.match(fuenteApp, /parsearMonto, montoTexto,/);
});

/* ---------- repaso: fotos de lo publicado ---------- */

await testA('fotos: si las de lo elegido no se pueden leer, no se ofrecen las de otro color', async () => {
  const m = montarFotos({ items: dosColores });
  // Vinieron las del azul; las dos del rojo (lo elegido de entrada) fallaron.
  m.porItem({ MLA3: fotosDe('azul1') }, [{ id: 'MLA1' }, { id: 'MLA2' }]);
  await m.d.abrir();
  assert.deepEqual([m.alcance(), m.lista(), m.$('fotospub-revisar').disabled], ['color:Rojo', [], true]);
  assert.match(m.aviso(), /No pude leer las fotos de: 40 · Rojo, 41 · Rojo/);
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual(m.escrituras(), []);
  m.$('fotospub-alcance').value = 'color:Azul';
  m.d.alCambiarAlcance();
  assert.deepEqual(m.lista(), ['azul1']);
  m.$('fotospub-alcance').value = 'color:Rojo';
  m.d.alCambiarAlcance();
  assert.deepEqual([m.lista(), /No pude leer las fotos de lo que elegiste/.test(m.aviso())], [[], true]);
  // Con fotos nuevas sí se puede: van solo a las rojas, y antes de enviarlas cuentan como cambios sin guardar.
  await m.d.agregar(['nueva.jpg']);
  assert.equal(m.d.sinGuardar(), true);
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual(m.puts(), [['MLA1', ['sub-1']], ['MLA2', ['sub-1']]]);
});


test('talle por talle: una coma o un signo menos no se leen como otro número', () => {
  const fila = (p = '', s = '') => ({ id: 'a', rotulo: 'Talle 40', precio: 1000, stock: 2, escrito: { precio: p, stock: s } });
  for (const [p, s] of [['1,5', ''], ['1500,50', ''], ['-500', ''], ['', '1,5'], ['', '-3'], ['', ',']]) {
    const r = PorTalle.cambiosDeFilas([fila(p, s)]);
    assert.deepEqual([r.cambios, /sin decimales ni signo menos/.test(r.error)], [[], true], `${p}|${s}`);
  }
  // Los puntos de miles y los ceros después de la coma sí se entienden.
  assert.deepEqual(PorTalle.cambiosDeFilas([fila('1.500,00', '1.500')]).cambios.map(c => c.despues), [1500, 1500]);
});

await testA('talle por talle: lo tipeado con coma o menos queda a la vista y no se envía', async () => {
  const m = montarTalles();
  await m.d.cargar();
  // Tecla por tecla, como se escribe de verdad: cada una pasa por el campo.
  const tipear = (i, campo, texto) => { m.escribir(i, campo, ''); for (const c of texto) m.escribir(i, campo, m.entrada(i, campo).value + c); };
  tipear(0, 'stock', '1,5');
  tipear(1, 'precio', '1500,50');
  tipear(2, 'stock', '-3');
  assert.deepEqual([m.entrada(0, 'stock').value, m.entrada(1, 'precio').value.replace(/\./g, ''), m.entrada(2, 'stock').value], ['1,5', '1500,50', '-3']);
  m.d.revisar();
  await m.d.enviar();
  assert.deepEqual([m.puts(), m.$('portalle-confirmar').hidden], [[], true]);
  assert.match(m.aviso(), /sin decimales ni signo menos/);
});


await testA('fotos: cerrado a la fuerza mientras envía, desde otra publicación no se muestran las de la primera', async () => {
  let soltar;
  const m = montarFotos({ retener: { '/api/publicaciones/MLA1': new Promise(r => { soltar = r; }) } });
  await m.d.abrir();
  m.d.mover(0, 1);
  m.d.revisar();
  const yendo = m.d.enviar();
  await tick();
  m.$('fotospub').open = false;   // Esc o «atrás» dos veces: el navegador lo cierra igual
  m.pub.reg = { id: 'B' };
  await m.d.abrir();
  assert.equal(m.$('fotospub').open, false);
  assert.match(m.toasts.at(-1), /Todavía se están enviando las fotos de otra publicación/);
  m.pub.reg = { id: 'A' };        // en la misma sí: se vuelve a ver cómo va
  await m.d.abrir();
  assert.equal(m.$('fotospub').open, true);
  soltar();
  await yendo;
});


await testA('talle por talle: cerrado a la fuerza mientras envía, en otra publicación no queda la tabla de la primera', async () => {
  let soltar;
  const m = montarTalles({ retener: { MLA1: new Promise(r => { soltar = r; }) } });
  await m.d.cargar();
  m.$('portalle').open = true;
  m.escribir(0, 'precio', '1500');
  m.escribir(1, 'precio', '2500');
  m.d.revisar();
  const yendo = m.d.enviar();
  await tick();
  m.pub.reg = { id: 'B' };   // Esc o «atrás» dos veces y se abrió otra publicación
  m.d.reiniciar();
  assert.deepEqual([m.$('portalle-filas').hijos.length, m.$('portalle').open, m.$('portalle-aviso').hidden], [0, false, true]);
  soltar();
  await yendo;
  // Lo confirmado se manda igual, entero, y queda anotado en la publicación que era.
  assert.deepEqual(m.puts(), [['MLA1', 'precio', 1500], ['MLA2', 'precio', 2500]]);
  assert.deepEqual([m.cambiados[0][0], m.cambiados[0][1].length, m.pub.ocupado], ['A', 2, false]);
  assert.match(m.toasts.at(-1), /Los 2 cambios quedaron hechos/);
  assert.deepEqual([m.$('portalle-filas').hijos.length, m.$('portalle-aviso').hidden, m.d.sinGuardar()], [0, true, false]);
});


await testA('panel: sin ficha ni seguimiento, un cambio y las fotos alcanzan a todos los talles que anota el historial', async () => {
  const m = montarPanel({ fichaCaida: true });
  await abrirCon(m, { ...regA, mlItems: talles3.map(t => ({ ...t })) });   // como viene de la lista: sin seguimiento todavía
  assert.deepEqual(m.panel.idsDelPanel(), ['MLA1', 'MLA2', 'MLA3']);
  assert.deepEqual(m.panel.itemsDelPanel().map(i => i.talle), ['40', '41', '42']);   // lo que usa «Cambiar fotos»
  await abrirCon(m, regB);   // de una sola publicación sigue siendo una
  assert.deepEqual([m.panel.idsDelPanel(), m.panel.itemsDelPanel()], [['MLB1'], []]);
});


test('para revisar: si de una publicación faltó el seguimiento de un talle, lo dice y no afirma que no tiene ventas', () => {
  const mlItems = [{ id: 'MLA1', talle: '40' }, { id: 'MLA2', talle: '41' }];
  const r = ParaRevisar.armarRevision([regP('a', { mlItems })], { a: segP({ visitas: 90, talles: [{ talle: '40', estado: 'activa', disponibles: 1, visitas: 90 }] }) });
  assert.deepEqual(idsDe(r), nada);
  assert.deepEqual(ParaRevisar.mensajesDeRevision(r), {
    estado: 'En lo que se pudo revisar no hay nada pendiente.',
    notas: '1 publicación tiene talles sin seguimiento: puede faltar algo.'
  });
});


test('para revisar: si faltan las visitas de algún talle, la suma no se muestra como total ni se da por poca', () => {
  const talles = visitas => visitas.map((v, i) => ({ talle: String(40 + i), estado: 'activa', disponibles: 1, visitas: v }));
  const r = ParaRevisar.armarRevision([regP('a'), regP('b')], {
    a: segP({ visitas: 45, talles: talles([45, null]) }),   // como las suma el Worker: lo que no hay cuenta como nada
    b: segP({ visitas: 10, talles: talles([10, null]) })
  });
  assert.deepEqual(idsDe(r), { ...nada, sinVentas: ['a: Al menos 45 visitas y ninguna venta'] });
  assert.match(ParaRevisar.mensajesDeRevision(r).notas, /1 activa no tiene dato de visitas/);
});


await testA('sin respuesta (se cortó): los avisos no afirman que quedó como estaba', async () => {
  const corte = () => Object.assign(new Error('Failed to fetch'), { incierto: true });
  const talles = montarTalles({ responde: id => (id === 'MLA2' ? corte() : null) });
  await talles.d.cargar();
  talles.escribir(0, 'precio', '5000');
  talles.escribir(1, 'precio', '5000');
  talles.d.revisar();
  await talles.d.enviar();
  assert.match(talles.aviso(), /Se hicieron 1 de 2\. No se pudo confirmar: Talle 41, precio \(Failed to fetch\)\. Puede que se haya hecho igual/);
  assert.doesNotMatch(talles.aviso(), /No se hizo|Falló/);
  assert.equal(talles.entrada(1, 'precio').value, '5000', 'sigue a mano para reintentar');

  // «Cambiar fotos», precio, stock y estado usan el mismo texto.
  const fotos = montarFotos({ falla: { '/api/publicaciones/MLA2': corte() } });
  await fotos.d.abrir();
  fotos.d.mover(0, 1);
  fotos.d.revisar();
  await fotos.d.enviar();
  assert.match(fotos.aviso(), /Fotos cambiadas en 2 de 3 talles\. No se pudo confirmar en: 41 \(Failed to fetch\)/);
  assert.doesNotMatch(fotos.aviso(), /quedaron como estaban/);
  const uno = await front.aplicarEnCadaItem(['MLA1'], {}, async () => { throw corte(); });
  assert.equal(front.textoResultado('precio', 1, uno.fallos), 'No se pudo confirmar: Failed to fetch. Puede que se haya hecho igual: miralo en MercadoLibre.');
});


/* ---------- repaso: el cartel de avisos y los diálogos modales ---------- */

test('cartel: va adentro del diálogo de más arriba, cualquiera sea, y vuelve cuando no queda ninguno', () => {
  const pagina = { append(x) { x.parentNode = pagina; } };
  const cartel = { parentNode: pagina };
  const dialogo = () => ({ open: false, append(x) { x.parentNode = this; } });
  const [panel, fotos, editor] = [dialogo(), dialogo(), dialogo()];
  const vigilados = [];
  let avisar;
  CartelVY.crearCartel({ cartel, dialogos: [panel, fotos, editor], Observador: class {
    constructor(cb) { avisar = (...d) => cb(d.map(target => ({ target }))); }
    observe(d, opciones) { vigilados.push([d, opciones.attributeFilter]); }
  } });
  assert.deepEqual(vigilados.map(v => v[1]), [['open'], ['open'], ['open']]);
  const poner = (d, abierto) => { d.open = abierto; avisar(d); };
  const donde = () => (cartel.parentNode === pagina ? 'página' : ['panel', 'fotos', 'editor'][[panel, fotos, editor].indexOf(cartel.parentNode)]);
  const pasos = [];
  for (const [d, abierto] of [[panel, true], [fotos, true], [editor, true], [editor, false], [panel, false], [fotos, false]]) { poner(d, abierto); pasos.push(donde()); }
  assert.deepEqual(pasos, ['panel', 'fotos', 'editor', 'fotos', 'fotos', 'página']);
  // El orden es el de apertura, no el de la página; cerrar y reabrir en el acto lo deja arriba.
  poner(editor, true);
  poner(panel, true);
  assert.equal(donde(), 'panel');
  avisar(editor, editor);   // close() y showModal() seguidos: llegan juntos y ya está abierto
  assert.equal(donde(), 'editor');
});

test('cartel: app.js lo pone sobre todos los diálogos de la página y está en index.html y sw.js', () => {
  const lee = f => readFileSync(new URL(f, import.meta.url), 'utf8');
  assert.match(fuenteApp, /CartelVY\.crearCartel\(\{ cartel: \$\('toast'\), dialogos: \[\.\.\.document\.querySelectorAll\('dialog'\)\], Observador: MutationObserver \}\);/);
  const html = lee('../index.html');
  assert.ok(html.indexOf('src="cartel.js') > 0 && html.indexOf('src="cartel.js') < html.indexOf('src="app.js'));
  assert.ok(html.lastIndexOf('<dialog ') < html.indexOf('src="app.js'), 'los diálogos ya existen cuando corre app.js');
  assert.match(lee('../sw.js'), /'cartel\.js\?v=\d+'/);
  assert.doesNotMatch(lee('../panel.js'), /\$\('toast'\)/, 'el panel ya no lo mueve por su cuenta');
});

console.log(`\n${n} tests en verde`);
