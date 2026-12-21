# Chat antes del contrato

Conversación entre un Cliente y un Host (N6, parte 2a: texto; parte 2b: fotos). Alcance: líneas 93-106; decisiones del 15 de diciembre de 2026 en la sección 5. El chat libre con archivos, después del pago, llega en N8.

- Reglas puras: `lib/domain/chat.ts` (con sus tests)
- Servidor: `lib/server/chat.ts`; acciones en `app/[locale]/(app)/chat-actions.ts`
- Tablas: `messages` y `message_blocks`, más el contador y las marcas de lectura de `conversations` (migración `20261215191528_chat.sql`); `messages.photo_ids` y `message_photos` (migración `20261215214337_chat_photos.sql`)
- Fotos: `lib/server/chat-photos.ts`, procesadas con `processChatPhoto` de `lib/server/image-processing.ts`; se ven por `app/api/chat-photos/[id]/route.ts`

## Conversación

Una sola por pareja Cliente–Host, aunque el Host tenga varias publicaciones. Se abre con la primera solicitud o con **"Contactar al Host"** en la ficha de una publicación (botón secundario, junto al formulario de solicitud). Las solicitudes de la pareja aparecen como tarjetas arriba del chat.

## Filtro de datos de contacto

Antes del contrato, el servidor revisa cada mensaje y tapa con `•••` solo los patrones obvios (alcance 96-102):

| Tipo | Qué detecta |
| --- | --- |
| `phone` | 7 o más dígitos, seguidos o unidos por espacios, guiones, puntos o paréntesis, con `+` opcional. No tapa un monto con `$` delante o con moneda detrás (`$1.500.000`, `1.500.000 COP`). |
| `email` | `algo@dominio.tld` |
| `handle` | `@usuario` al inicio o después de un espacio o signo (no una `@` suelta ni dentro de un email) |
| `app` | las palabras whatsapp (también "whats app"), instagram y telegram, sin importar mayúsculas |

"$1,500" y "1500" pasan sin cambios.

**Mensaje con datos de contacto** (decisión del 15 de diciembre): se envía tapado, las dos personas lo ven con la nota "Producette ocultó datos de contacto" y cuenta para el límite. El texto original queda en `message_blocks`, que solo lee el panel.

## Límite de 20 mensajes

- Cuenta los mensajes de las dos personas juntos (`conversations.message_count`).
- Desde el mensaje 18 los dos ven cuántos quedan.
- Con 20 el chat se pausa: el mensaje 21 se rechaza y los dos ven el aviso. Solo una cotización (N7) lo reabre, con un contador nuevo. Una solicitud nueva no lo reinicia. Mientras tanto, el Host puede declinar y el Cliente enviar otra solicitud.
- El servidor bloquea la fila de la conversación al enviar, así dos mensajes a la vez nunca pasan los dos como el 20.

## Avisos

| Evento | A quién | Campana | Email |
| --- | --- | --- | --- |
| Mensaje nuevo, si no tenía nada sin leer de esa persona | La otra persona | Sí, al momento | Sí, 10 minutos después, si sigue sin leer |
| Más mensajes mientras sigue sin leer | — | No | No |

Al abrir la conversación (o recibir un mensaje con ella abierta) se marca leída, se marcan leídas sus campanas de chat y se descartan sus emails que todavía esperan (`skip_reason = 'read_in_app'`). La bandeja de cada modo muestra cuántos mensajes hay sin leer.

**Por qué el email espera 10 minutos** (decisión del 15 de diciembre): en un chat en vivo, quien recibe lee cada mensaje al llegar, así que cada mensaje empezaría otra racha sin leer y mandaría otro email. Con la espera, el email solo llega a quien de verdad no vio el mensaje. La espera es `CHAT_EMAIL_DELAY_MINUTES` en `lib/domain/chat.ts`; el email ya en envío (con el lease de `sweep` activo) no se cancela.

## Respuesta a una solicitud

Un mensaje del Host dentro del plazo guarda `responded_at` en todas las solicitudes abiertas de la conversación que esperaban respuesta ([solicitudes.md](solicitudes.md)). Un mensaje del Cliente no.

## Fotos

Decisiones del 15 de diciembre: hasta 5 fotos por mensaje, de hasta 10 MB cada una; un mensaje con fotos cuenta como **un** mensaje del límite de 20, y con el chat en pausa tampoco se suben fotos.

1. El navegador pide una URL firmada de subida (`createChatPhotoUploadAction`). El servidor comprueba que es una de las dos personas, que el chat no está en pausa y el tipo y tamaño, y fija la ruta `photo-uploads/chat/<conversación>/<uuid>`.
2. El navegador sube el original con `uploadToSignedUrl`.
3. `processChatPhotoAction` descarga el original, lo procesa con sharp (orientación aplicada, sin EXIF ni GPS, WebP de 400 y 1600 px de ancho, sin agrandar) y guarda las variantes en el bucket privado `chat-files` como `<conversación>/<foto>-<ancho>.webp`. Crea la fila de `message_photos` sin mensaje y borra el original pase lo que pase. Una foto por llamada.
4. `sendChatMessage` recibe los ids. Dentro de la transacción del envío, el servidor bloquea las fotos (`FOR UPDATE`) y comprueba que son de quien envía, de esta conversación y que no están en otro mensaje. Luego las une al mensaje. Si alguna no cumple, responde `photosInvalid`.

Si el envío falla después de subir, el navegador guarda los ids ya procesados y al reintentar no vuelve a subir esas fotos.

- **Qué se filtra:** el texto que acompaña a las fotos pasa por el mismo filtro. Las fotos no se pueden filtrar. Por eso el chat muestra, al elegir fotos, que mostrar datos de contacto en una foto incumple los Términos y puede llevar a la suspensión.
- **Pendiente:** los Términos todavía son un texto provisional. Esta regla debe quedar en la versión final.
- **Cómo se ven:** cada `<img>` apunta a `/api/chat-photos/<id>?w=400|1600`. La ruta comprueba la sesión: sin sesión responde 401. Comprueba también que quien pide es una de las dos personas y que la foto ya está en un mensaje, o que es suya y aún no la envió. Si todo cumple, redirige a una URL firmada de 2 minutos, con `Cache-Control: private, no-store`. Una foto ajena y una inexistente responden el mismo 404.
- **Proxy:** el proxy deja pasar `/api/*` sin el idioma en la URL.
- **HEIC:** el sharp instalado no lee HEIC. Una foto HEIC se rechaza con un mensaje que pide compartirla como JPEG o activar "Más compatible" en la cámara. Safari en iPhone suele convertirlas a JPEG al subirlas.
- **Conservación:** las fotos enviadas se guardan mientras exista la conversación. Si se borra una cuenta, se anonimiza y las fotos quedan como evidencia para disputas.
- **Limpieza nocturna:** `clean-unsent-chat-photos` (en `nightly`) borra las fotos procesadas que nunca se enviaron después de 24 horas, en lotes con `FOR UPDATE SKIP LOCKED`. Los originales sin procesar los borra `clean-photo-uploads`.
- En la bandeja, un mensaje solo con fotos se muestra como "Foto" o "N fotos".

## Tiempo real

- Un trigger (`private.broadcast_message`, `security definer`) emite cada mensaje guardado con `realtime.send` en el canal privado `conversation:<id>`, con el contador ya actualizado y los ids de sus fotos (`photoIds`).
- Una política sobre `realtime.messages` deja recibir ese canal solo a las dos personas de la conversación. No hay política de insert: el navegador no emite.
- El navegador se une con `private: true` después de `realtime.setAuth()`. Cada vez que queda escuchando (la primera vez y al reconectarse) recarga la página desde el servidor, porque Realtime no repite lo que pasó antes de escuchar: entre que el servidor armó la página y la suscripción, o mientras estuvo desconectado.
- Las cotizaciones (N7) llegan como mensajes con `quoteId`, y sus cambios de estado como el evento `quote` en el mismo canal ([cotizaciones.md](cotizaciones.md)).
- Los canales públicos de Realtime están desactivados en dev y staging (hecho por la persona el 21 de diciembre de 2026), así que solo funcionan los privados. **[Persona]** Repetirlo en producción al crearla (Paso 9; está en la lista de `docs/plan-entornos.md`).

## Panel: Mensajes bloqueados

Decisión del 15 de diciembre: `/admin/messages` lista las conversaciones con más de 3 bloqueos y alguno sin revisar, primero la del bloqueo sin revisar más antiguo. Solo admin y soporte (alcance 197); finanzas no ve el contenido del chat.

- El detalle muestra solo los mensajes tapados: el texto original, lo que se mostró, quién lo escribió y qué se detectó.
- "Marcar revisada" pide una nota, marca revisados todos los bloqueos pendientes y escribe `chat.blocks.review` en `audit_log`, en la misma transacción.
- Si la conversación vuelve a tener un bloqueo, regresa a la cola.
- Suspender cuentas reincidentes llega con la gestión de usuarios (N12).

## Pantallas

- **Mensajes** en Modo Cliente (`/account/messages`, pestaña de Mi cuenta y menú) y en Modo Host (`/host/messages`, menú): una fila por conversación, la más reciente primero, con el último mensaje y cuántos hay sin leer.
- **Conversación** (`/account/messages/<id>` y `/host/messages/<id>`): con quién es, el aviso verde de Pago Protegido, las solicitudes de la pareja, los mensajes (la lista se desplaza dentro de su caja) y el campo para escribir con "Agregar fotos" (botón con borde, con vista previa y "×" para quitar cada foto) y el botón coral "Enviar". Ctrl + Enter también envía. Los mensajes se muestran en su idioma original.
- Desde Solicitudes (Cliente y Host) cada solicitud tiene "Abrir el chat".

## Seguridad

- El navegador no escribe `messages` ni `conversations`: solo tienen `grant select` para `authenticated`, y RLS deja leer a las dos personas de la conversación. `message_blocks` y `message_photos` no tienen grants para el navegador. `chat-files` no tiene políticas de Storage: solo el servidor lee y firma.
- Enviar es una Server Action: autenticación (email verificado y onboarding), validación con Zod y autorización sobre la conversación bloqueada dentro de la transacción.
- `tests/rls/chat.rls.test.ts` lo prueba contra dev, incluido el canal privado: la pareja lo recibe y otra persona recibe "Unauthorized". `tests/rls/chat-photos.rls.test.ts` prueba el recorrido de las fotos con Storage: sin EXIF, el original borrado, quién las ve, el envío y la limpieza. `tests/e2e/chat.test.ts` prueba que un mensaje y una foto llegan al otro navegador sin recargar. También prueba que otra persona recibe 404.
