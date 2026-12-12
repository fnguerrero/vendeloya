# VendeloYa

Publicador personal de MercadoLibre. Sacás 1 a 6 fotos, la IA identifica el producto y arma la publicación (título, condición, categoría, ficha técnica, descripción y precio sugerido). La revisás, MercadoLibre la valida sin publicar, y recién ahí aparece el botón Publicar, con una confirmación más.

Es de uso personal: una sola cuenta de MercadoLibre, sin multiusuario.

## Cómo está armado

```
index.html, app.js, styles.css   PWA en vanilla JS, sin build (Worker de estáticos vendeloya-app)
config.js                        URL del Worker (no es secreta)
cartel.js                        el cartel de avisos, adentro del diálogo que esté arriba (si no, quedaría tapado)
wrangler-app.toml, .assetsignore deploy de la app y lo que NO se publica
sw.js, manifest.webmanifest      instalable desde Chrome Android
importar.js                      diálogo «Importar de MercadoLibre»
fotos-pub.js                     «Cambiar fotos» de una publicación ya publicada
por-talle.js                     tabla de precio y stock talle por talle, en el panel
ventas.js                        diálogo «Ventas»: ventas y mensajes de post-venta (y sus datos del demo)
para-revisar.js                  «Para revisar»: preguntas, pausadas, sin stock y con visitas sin ventas
cuadrar.js                       «Cuadrar todas las fotos»: vista previa, confirmación y deshacer
respuestas.js                    respuestas guardadas: frases propias para preguntas y post-venta (en el dispositivo)
worker/worker.js                 backend en Cloudflare Workers: OAuth, MercadoLibre y rutas
worker/registros.js              historial y borradores en el KV (reg:<id> + índice regs)
worker/importacion.js            publicaciones que ya están en ML → registros del historial
worker/ventas.js                 ventas y mensajes: qué se muestra, validación y permisos
worker/ia.js                     las dos llamadas a Claude (claude-opus-5-5)
worker/logica.js                 lógica pura: atributos, armado del ítem, precio, errores
worker/test.mjs                  tests de logica.js sin red:  node worker/test.mjs
NOTAS-API.md                     lo verificado de la API de MercadoLibre (17/10/2026)
```

El flujo de punta a punta:

1. **Fotos.** Se redimensionan en el celu a 1200 px, lo que recomienda MercadoLibre.
2. **`/api/analizar`.** Una llamada a Claude con las fotos devuelve qué es, el título, la condición, la descripción y un precio estimado. Después, el predictor de MercadoLibre (`domain_discovery`) da 3 categorías posibles. Se traen los atributos de la primera y una segunda llamada a Claude, sin fotos y con poco esfuerzo, completa la ficha técnica. El precio se intenta sacar de la búsqueda de MercadoLibre; si está cerrada, queda el de la IA marcado como estimado.
3. **Revisión.** Todo es editable. Al cambiar de categoría se trae la ficha nueva.
4. **`/api/revisar`.** Sube las fotos (y no las vuelve a subir después) y llama a `POST /items/validate`. **No publica nada.**
5. **`/api/publicar`.** Solo se habilita si la última revisión dio OK y no se tocó nada después, y pide confirmación. Hace `POST /items` y después la descripción. Antes del `POST /items` el Worker anota el intento (registro + contenido, clave `intento:` del KV, un día) y, si MercadoLibre contesta con id, lo que salió (`publicado:`, también un día). Si la respuesta se pierde, la app dice que no sabe si salió; al publicar otra vez lo mismo desde el mismo registro, el Worker devuelve la publicación que ya existe o, si el intento quedó sin confirmar o todavía está saliendo, no crea nada y la app ofrece «No está: publicar igual» (con varias variantes, «No está ninguna: publicar todas igual»; si alguna ya está, se saca de la lista antes de publicar). Un rechazo (4xx) borra la marca. Cambiar un dato (precio, descripción) tampoco alcanza para repetirla: el intento se anota además por registro y variante, y para crear otra hay que tocar «publicar igual». Tampoco agregarle talles o colores a una que quedó en duda sin ellos. No cubre cambiarle el talle o el color a una fila ni pasar de varias variantes a una sola, ni un reintento que el KV todavía no ve (entre dos puntos de Cloudflare puede tardar cerca de un minuto; dos pedidos en el mismo instante tampoco se frenan).

### Historial y borradores

Cada análisis es un registro guardado en el KV del Worker (`reg:<id>`, con fotos, análisis, lo editado y el estado), más un índice `regs` para la lista. Lo que se edita en la revisión se autoguarda a los 1,2 segundos. El registro abierto se recuerda en el navegador, así que al recargar se retoma. Estados: borrador, revisada (pasó el validador) y publicada (con el link). Como está en la nube, se ve igual desde el celu y la PC. Borrar del historial usa Deshacer y no despublica nada en MercadoLibre.

### Ventas y mensajes

El botón **Ventas y mensajes** de «Tus publicaciones» lista las ventas de la cuenta y, al tocar una, sus mensajes de post-venta (mirarlos no los marca como leídos). Cada venta dice cuánto queda (total − comisión de MercadoLibre − costo × cantidad − envío a tu cargo, con lo cargado en «Costos y ganancia»); si falta un dato dice cuál y no entra en el total. Necesita el Worker desplegado con esta versión. El botón **Para revisar** junta, con el seguimiento que la app ya trae, las publicaciones con preguntas sin responder, pausadas, sin stock o activas con 30 visitas o más y ninguna venta. Un mensaje sale solo después de ver el texto y tocar **Sí, enviar**; nunca se reintenta solo. Los datos de quien compra no se guardan en el KV, en el navegador ni en los logs, y no se muestran teléfono, documento ni dirección.

### Cambiar las fotos de lo publicado

En el panel de una publicación, **Cambiar fotos** muestra las que tiene en MercadoLibre: se pueden sumar, sacar, reordenar (la primera es la portada) y recortar a 1:1 con el editor. Con talles o colores, «Aplicar a» permite todas, un color o una sola; con varios colores arranca en el primero para no pisar los demás. Antes de enviar se ve cómo quedan y a cuáles. Primero se suben las nuevas (si una falla no se toca ninguna publicación) y después se cambia una por una, diciendo cuáles fallaron. Una publicación nunca puede quedar sin fotos.

### Costos de lo publicado

En el panel, **Tus costos** carga lo que costó el producto y el envío a tu cargo (también de las importadas o publicadas sin ese dato, incluso ya vendidas). Se guarda en el registro de la app, no toca MercadoLibre, y con eso «Ventas» calcula cuánto queda.

### Precio y stock talle por talle

En el panel de una publicación con talles o colores, **Precio y stock talle por talle** trae cómo está cada uno y deja editarlos por separado. Se manda solo lo que cambió, después de un resumen y de tocar **Sí, cambiar**, de a uno; si alguno falla se dice cuál y queda escrito para reintentar. No usa ni cambia «Aplicar a».

### Avisos de preguntas, ventas y mensajes

En **Ajustes → Avisos en este dispositivo → Activar avisos** el dispositivo queda anotado y recibe notificaciones (Web Push) de preguntas sin responder, ventas pagadas y mensajes de post-venta. Cada tipo se tilda o destilda ahí mismo; los dispositivos que ya estaban anotados siguen solo con preguntas hasta que se tilden los otros. Al tocar el aviso se abre la publicación (pregunta) o la venta (venta y mensaje). El Worker revisa cada 10 minutos (cron de `wrangler.toml`), solo lee en MercadoLibre (los mensajes con `mark_as_read=false`) y, sin dispositivos anotados, no consulta nada. Cada cosa se avisa una sola vez y en el KV quedan solo ids (en mensajes, además, cuántos sin leer tiene cada conversación). Ningún aviso lleva datos de quien compra o pregunta: el de venta dice el producto y el total; el de mensaje no lleva el texto. Al activar ventas o mensajes se arranca desde ese momento. El par de claves VAPID lo genera el Worker y queda en el KV: no hay secretos nuevos que cargar. Hasta 5 dispositivos, 5 avisos de cada tipo por vuelta y 30 envíos en total (el resto sale en la siguiente). En iPhone y iPad hay que instalar la app (Compartir → Agregar a inicio) antes de activarlos. Si una revisión falla (token vencido, falta de permiso, MercadoLibre caído), el motivo queda en `push:fallo` y Ajustes lo muestra, hasta que una vuelta salga entera.

Para ponerlo en marcha: `npx wrangler deploy` dentro de `worker/` (registra el cron) y después `npx wrangler deploy --config wrangler-app.toml` desde esta carpeta.

### Volver atrás con el cron

Si hay que apagar los avisos, el cron se desactiva desde la configuración de wrangler **de la API** (`worker/wrangler.toml`, el Worker `vendeloya`; `wrangler-app.toml` es solo la app y no tiene cron):

1. En `worker/wrangler.toml`, en el bloque `[triggers]`, cambiar `crons = ["*/10 * * * *"]` por `crons = []`.
2. Volver a desplegar la API: `npx wrangler deploy` dentro de `worker/`.

Desde ese deploy el Worker deja de revisar y no llegan más avisos; todo lo demás (panel, preguntas, ventas, publicar) sigue igual, y los dispositivos anotados quedan en el KV. Para volver a encenderlo, restaurar `crons = ["*/10 * * * *"]` y desplegar de nuevo: las preguntas que sigan sin responder y no se hayan avisado salen de a 5 por vuelta. El cron se puede verificar en el panel de Cloudflare, en el Worker `vendeloya`, en la sección de Cron Triggers.

### Seguridad

- El token de MercadoLibre vive en KV, porque el refresh token es de un solo uso y rota en cada renovación.
- Las claves (MercadoLibre y Claude) son secretos del Worker: nunca bajan al navegador.
- Todo `/api/*` pide el header `x-clave` igual a `APP_SECRET`. El Origin solo no alcanza, porque se falsifica con curl, y esta app publica en una cuenta real. La clave se carga una vez en **Ajustes** de la app y queda solo en ese dispositivo.
- El OAuth usa PKCE y `state` de un solo uso que vence a los 10 minutos.

## Puesta en marcha (una sola vez)

1. **App de MercadoLibre** en https://developers.mercadolibre.com.ar/devcenter, con la cuenta principal:
   - Redirect URI: `https://vendeloya.fnguerrero.workers.dev/oauth/callback`
   - PKCE activado.
   - Permisos: Usuarios y Publicación y sincronización, con lectura y escritura. Para preguntas y mensajes, Comunicaciones pre y post venta (lectura y escritura); para Ventas, Venta y envíos de un producto (lectura). Después de cambiar permisos hay que tocar «Volver a conectar» en Ajustes.
2. **KV**: `npx wrangler kv namespace create KV` dentro de `worker/`, y pegar el `id` en `wrangler.toml`.
3. **Secretos**: `powershell -ExecutionPolicy Bypass -File "W:\Working Folder Personal\Apps\VendeloYa\tools\cargar-secretos.ps1"` pide uno por uno `ML_CLIENT_ID`, `ML_CLIENT_SECRET`, `ANTHROPIC_API_KEY` y `APP_SECRET` (una clave inventada por vos), muestra cuáles quedaron cargados y abre la app. Mientras falte alguno, la app muestra **Falta configurar** arriba y dice cuáles.
4. **Deploy del Worker**: `npx wrangler deploy` dentro de `worker/`.
5. **La app**: `npx wrangler deploy --config wrangler-app.toml` desde esta carpeta. Queda en https://vendeloya-app.fnguerrero.workers.dev. Es un Worker de solo estáticos, separado de la API: **no usar el nombre `vendeloya`, que es la API**. Ojo: `wrangler pages ...` en wrangler 4.151+ ya no crea un Pages clásico, despliega un Worker con la config de la carpeta. GitHub Pages no se llegó a activar. Si la app se publica en otro lado, sumar el origen a `ORIGENES` en `worker/worker.js`.
6. En la app: **Ajustes** → cargar la misma `APP_SECRET`. Después **Conectar MercadoLibre** (el botón de arriba) y autorizar.

## Correrlo local

- App: `py -3 -m http.server 5610` en esta carpeta, y abrir http://localhost:5610 (pega contra el Worker real).
- **Modo demo**: http://localhost:5610/?demo=1 recorre toda la pantalla con respuestas de mentira, sin Worker, sin gastar en la API y sin publicar.
- Tests: `node worker/test.mjs`.

## Antes de la primera publicación real (checklist)

1. **Validar todo de una vez**, contra la cuenta real y sin publicar nada (el lote solo sube una foto de prueba):
   `$env:VENDELOYA_CLAVE = [Net.NetworkCredential]::new('', (Read-Host "Clave de la app" -AsSecureString)).Password` y después `node "W:\Working Folder Personal\Apps\VendeloYa\tools\validar-todo.mjs"` (con `--sin-lote` se saltea la foto). Tiene que dar el lote en "8 de 8 validados" y ningún paso para revisar. Si "condicionales" da 404 o 405, ML no ofrece ese endpoint: no aporta y se puede sacar.
2. **Probar el escáner en el celular** (Chrome): armar un borrador, abrir "Más datos" y tocar "Escanear con la cámara" frente a un código de barras.
3. **Armar un producto real hasta la confirmación**: fotos, "Armar la publicación", completar lo que falta y tocar Publicar. Si es ropa o calzado, cargar los talles (y colores) en la tabla. En la ventana de confirmación leer el detalle y, si todavía no querés publicar, tocar **No**.
4. **Publicar** recién cuando la confirmación muestra lo que querés (título, precio, envío, una línea por variante). Después, desde el panel de la publicada se ajustan precio, stock y descripción.

## Pendientes

- **Catálogo**: las categorías con catálogo obligatorio (celulares, electrónica de marca) quedan fuera del MVP. Ahí hay que buscar el producto en `/products/search` y publicar con `catalog_product_id`, y ese endpoint da 403 sin permisos especiales.
- **Código de barras (GTIN)**: la IA lee los números de abajo del código si se ven en una foto, y solo se usan si pasan el dígito verificador (`gtinValido` en `logica.js`). Un GTIN que la IA complete sin haberlo leído se borra. Si la categoría lo pide y no hay, se manda `EMPTY_GTIN_REASON = "El producto no tiene código registrado"`. Falta probar la lectura con fotos reales. Además, en el campo hay un botón **Escanear con la cámara** (`BarcodeDetector`, hoy solo Chrome en el celular y algunos navegadores de escritorio): un código vale cuando es un GTIN válido y sale en dos lecturas seguidas; sin soporte, se avisa y se escribe a mano.
- **Precio**: la búsqueda pública de MercadoLibre da 403 sin token. Falta probar si con token anda. Si no, el precio es la estimación de la IA, que es lo más flojo de la app. Otra opción es `/suggestions/items/{id}/details` después de publicar, que solo anda sobre ítems existentes.
- **Atributos condicionales**: mientras se completa la ficha, la app le pregunta a ML (solo lectura, `POST /categories/{id}/attributes/conditional`, con una pausa de 0,9 s) qué datos pasan a ser obligatorios con lo ya cargado y los avisa antes de revisar (no frena el Publicar). **Ojo: la documentación de ML no confirma ese endpoint** (solo la etiqueta `conditional_required` de `/categories/{id}/attributes`, que ya se trata como obligatoria). Si ML contesta 404/405 se apaga solo para esa categoría y cualquier otro fallo se ignora; para saber si existe de verdad, correr una vez `tools/probar-condicionales.mjs`.
- **Envío**: no se manda `shipping`, así que queda lo configurado en la cuenta.
- **Variantes** (talles y colores): con la cuenta de User Products MercadoLibre no admite el arreglo `variations`. Los **talles** se resuelven como un ítem por talle con el mismo `family_name`: en la revisión, la tabla "Talles a publicar" (ropa y calzado) arma una publicación por talle, cada una con su fila de la guía de talles y, si querés, su propia cantidad y su propio precio (vacío = los comunes), y un solo botón las revisa y las publica. Si ML rechaza uno, los demás salen y la pantalla dice cuál no. Los **colores** funcionan igual: cada fila de la tabla puede traer talle y/o color (la lista sugerida sale del atributo `COLOR` de la categoría), su cantidad, su precio y **sus propias fotos** (por índice de la tira); sale un ítem por talle y color, con `COLOR` y `SIZE` (con su fila de guía) puestos, y en categorías sin talle alcanza con los colores. Máximo 12 variantes por publicación; si reordenás o sacás fotos después de elegir las de una fila, revisá la selección. El seguimiento cubre todos los talles: el historial suma visitas, ventas, stock y preguntas de cada ítem (estado = el más vivo) y el panel muestra cómo va cada talle; las visitas se piden para los primeros 30 ítems por el límite de pedidos de un Worker. Precio, stock, descripción, pausar, reactivar y «marcar vendida» que se cambian desde el panel valen para todos los talles por defecto (cada uno queda con el mismo valor) o para el que se elija en "Aplicar a"; se aplican de a uno y, si alguno falla, el aviso dice cuál y los demás quedan como estaban.
- **Editar lo publicado**: desde el panel de cada publicada se cambian precio, stock (`available_quantity`), descripción (`PUT /items/{id}/description`), pausar/reactivar y cerrar. El título no se edita (con User Products es el `family_name`).
- **Usuario de test**: MercadoLibre pide probar con usuarios de test, no con la cuenta personal. La prueba del MVP llega hasta el validador. Si hace falta probar la publicación real sin riesgo, se crea uno con `POST /users/test_user`.
- **Cola de varios productos**: se guarda en el dispositivo (IndexedDB, `vendeloya-cola`): al cerrar o recargar la pestaña vuelve con sus fotos, lo que estaba armándose pasa a pendiente y lo ya armado queda como borrador del historial. Si el navegador no deja guardar, la app avisa que se pierde al cerrar.
