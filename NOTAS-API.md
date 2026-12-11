# API de MercadoLibre: lo verificado (17/10/2026)

Leído de developers.mercadolibre.com.ar y probado contra api.mercadolibre.com.
La doc bloquea fetchers con 403; se baja con `curl -A "Mozilla/5.0 ..."`.

## OAuth
- Autorizar: `https://auth.mercadolibre.com.ar/authorization?response_type=code&client_id=..&redirect_uri=..&state=..&code_challenge=..&code_challenge_method=S256`
- Token: `POST https://api.mercadolibre.com/oauth/token` (form-urlencoded) con `grant_type=authorization_code`, `client_id`, `client_secret`, `code`, `redirect_uri`, `code_verifier`.
- El access token dura 6 h. El refresh token es de **un solo uso**: cada renovación trae uno nuevo y solo vale el último. Vence a los 6 meses, o a los 4 meses sin usar la app.
- El redirect_uri tiene que ser HTTPS y coincidir exacto, sin partes variables: lo que haga falta va en `state`.
- Tiene que autorizar la cuenta principal. Un colaborador da `invalid_operator_user_id`.

## Categoría y atributos
- Predictor: `GET /sites/MLA/domain_discovery/search?q=TITULO&limit=3`. **Anda sin token.**
- Atributos: `GET /categories/{id}/attributes`, también **sin token**. Los tags que importan:
  - `required`: obligatorio.
  - `catalog_required`: obligatorio para catálogo.
  - `new_required`: obligatorio solo si el producto es nuevo.
  - `conditional_required`: depende del caso; se consulta con `POST /categories/{id}/attributes/conditional`.
  - `read_only`: no se envía.
- GTIN (código de barras) suele ser `conditional_required`. Si no hay código va `EMPTY_GTIN_REASON`, con valores como "El producto no tiene código registrado".
- La condición pasa a ser el atributo `ITEM_CONDITION` (Nuevo / Usado / Reacondicionado). `condition` sigue andando por compatibilidad.
- `GET /categories/{id}` trae `settings.max_title_length` (60), el precio mínimo y `max_pictures_per_item`.

## Fotos
- `POST /pictures/items/upload` con multipart (`file=@...`) devuelve un `id`, que se usa en el ítem como `pictures:[{id}]`.
- Acepta JPG y PNG de hasta 10 MB. Lo ideal es 1200x1200; el mínimo es 500x500 y el máximo 1920.

## Publicar
- `POST /items` con: `category_id`, `price`, `currency_id: ARS`, `available_quantity`, `buying_mode: buy_it_now`, `listing_type_id`, `pictures`, `attributes`, y `sale_terms` si corresponde.
- **User Products**: si el usuario tiene el tag `user_product_seller` (en `GET /users/me`), se manda `family_name` y **no** `title`. Desde 2025 deberían tenerlo todos los vendedores.
- Tipos de publicación: `free`, `gold_special` (Clásica) y `gold_pro` (Premium). Los disponibles salen de `GET /users/{id}/available_listing_types?category_id=..`.
- Descripción: `POST /items/{id}/description` con `{ "plain_text": "..." }`, después de crear el ítem. Solo texto plano: nada de HTML ni emojis.
- **Varios talles**: con User Products el arreglo `variations` da error. Cada talle es un ítem propio (mismo `family_name`, `SIZE` y `SIZE_GRID_ROW_ID` distintos, mismo `SIZE_GRID_ID`). La guía se busca una sola vez por publicación.
- **Editar**: `PUT /items/{id}` con `{ available_quantity }` o `{ price }`; descripción con `PUT /items/{id}/description?api_version=2` (si nunca tuvo, 404 y se crea con `POST`). Sin validar contra la cuenta real: solo ML simulado en `worker/test.mjs`.
- **Atributos condicionales**: la documentación solo confirma la etiqueta `conditional_required` (y `new_required` para ítems nuevos) en `GET /categories/{id}/attributes`. La app además prueba `POST /categories/{id}/attributes/conditional` con `{ attributes: [{id, value_id?, value_name}] }` y espera algo como `{ required_attributes: [{ id }] }`; **contrato confirmado el 15/11/2026 SIN token** (`tools/sonda-publica.mjs`, respuestas reales en `worker/fixtures/publico-ml.json`): responde 200 con `{ "required_attributes": [{ "id": "GTIN", "name": "Código universal de producto" }], "callbacks": [], "status": 200 }`; con el GTIN ya cargado o sin atributos devuelve `required_attributes: []`. Se mantiene el parser tolerante (`leerCondicionales`) y el apagado automático si da 404/405. Sonda con cuenta (por el Worker, con token): `tools/probar-condicionales.mjs`. **Atributo COLOR** (también público, `GET /categories/{id}/attributes`): existe con 51 valores y tags `required`, `allow_variations` y `defines_picture` en Zapatillas (MLA109027), Remeras (MLA109042) y Botas (MLA414251).
- **Validador**: `POST /items/validate` con el mismo cuerpo revisa todo **sin publicar**. Es lo que usa el botón "Revisar".

## Importar lo ya publicado (solo GET)
**Sin validar contra la cuenta real**: solo ML simulado en `worker/test.mjs`. Lo que se da por cierto:
- `GET /users/{user_id}/items/search?offset=&limit=` devuelve `{ results: [ids], paging: { total } }` con las publicaciones en cualquier estado; `offset` llega hasta 1000 (más allá haría falta `search_type=scan`, que no está hecho).
- `GET /items?ids=a,b` (hasta 20, con o sin `attributes=`) devuelve `[{ code, body }]` en el orden pedido; el cuerpo trae `seller_id`, `family_name`, `attributes[].value_name`, `pictures[].secure_url`, `shipping`, `sale_terms`.
- Las borradas vienen con `sub_status: ["deleted"]` y se saltean.
- `GET /items/{id}/description` devuelve `{ plain_text }`.
- Talles y colores = mismo `family_name` y categoría, distinto `SIZE`/`COLOR`.
- Las fotos de `http2.mlstatic.com` se pueden bajar desde el navegador (`Access-Control-Allow-Origin: *`, mirado el 30/11/2026 en una imagen pública de categorías, no en una de publicación).

## Ventas y mensajes de post-venta
**Sin validar contra la cuenta real ni releer la documentación**: solo ML simulado en `worker/test.mjs`. Lo que se da por cierto:
- `GET /orders/search?seller={id}&sort=date_desc&offset=&limit=20` devuelve `{ results: [orden], paging: { total } }`; cada orden trae `id`, `pack_id`, `date_created`, `status`, `total_amount`, `tags`, `payments[].status`, `shipping.id` (el estado del envío solo si viene; si no, las etiquetas `delivered`, `not_delivered`, `no_shipping`), `order_items[].item` con `variation_attributes`, y `buyer` (`id`, `nickname`, a veces nombre y apellido).
- Comisión de la venta: `order_items[].sale_fee`, tomada **por unidad** (se multiplica por `quantity`). La documentación no lo aclara: falta confirmarlo con una venta real de 2 o más unidades.
- `GET /messages/packs/{pack_id u order_id}/sellers/{id}?tag=post_sale&mark_as_read=false&limit=50&offset=` devuelve `{ messages, paging, conversation_status: { status, substatus } }`; cada mensaje con `from.user_id`, `text`, `message_date.created`, `message_attachments`, `message_moderation.status`.
- Enviar: `POST /messages/packs/{pack}/sellers/{id}?tag=post_sale` con `{ from: { user_id }, to: { user_id }, text }`; hasta 350 caracteres.
- El link a la venta es `https://www.mercadolibre.com.ar/ventas/{pack_id u order_id}/detalle`.
- Con Mercado Envíos, MercadoLibre puede exigir que la conversación se inicie con la guía de acciones (`/messages/action_guide/...`): no está hecho; en ese caso se muestra el motivo que devuelva.
- Permisos: «Venta y envíos de un producto» (ventas) y «Comunicaciones pre y post venta» (mensajes).

## Cambiar las fotos de lo publicado
Leído en la documentación («Trabajar con imágenes», «Sincroniza y modifica publicaciones», «User Products», 11/12/2026). **Sin validar contra la cuenta real**.
- `PUT /items/{id}` con `{ pictures: [{id}] }` **reemplaza** la lista: lo que no va se borra, el orden es el que se manda y la primera es la portada. Se puede con la publicación activa y también con ventas.
- Primero se suben todas las nuevas (`POST /pictures/items/upload`); si una falla no se manda ningún PUT.
- Con User Products cada talle o color es un ítem con sus fotos; MercadoLibre replica `pictures` (de forma asíncrona) a los ítems del mismo User Product.
- Se leen con `GET /items?ids=..&attributes=id,category_id,pictures`; el máximo es `settings.max_pictures_per_item` de la categoría.

## Avisos de ventas y mensajes (cron)
**Sin validar contra la cuenta real**: solo ML simulado en `worker/test.mjs`.
- `GET /messages/unread?role=seller&tag=post_sale` (documentado, 11/12/2026) → `{ user_id, results: [{ resource: "/packs/{id}/sellers/{id}", count }] }`. Solo lectura; `role` es obligatorio.
- La conversación se lee con `mark_as_read=false` (documentado: sin eso el GET la marca como leída). Se da por cierto que los mensajes vienen del más nuevo al más viejo (así está el ejemplo de la documentación): se miran los 20 primeros.
- Venta nueva: `status: "paid"` en `/orders/search?sort=date_desc&limit=50`, con `date_closed` (o `date_created`) posterior a la activación.

## Precio
- `GET /sites/MLA/search?q=` da **403 sin token** (probado). Falta probarlo con token. Si sigue cerrado, el precio lo estima la IA.
- `/products/search` también da 403.
- Las referencias de precio (`/suggestions/items/{id}/details`) solo andan sobre un ítem que ya existe.

## Pruebas
- No hay sandbox: se prueba en producción con usuarios de test (`POST /users/test_user`, hasta 10). La doc pide no usar la cuenta personal para pruebas. Por eso la prueba del MVP llega hasta el validador, y la primera publicación real la confirma Nico.
