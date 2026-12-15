# Chat antes del contrato

Conversación entre un Cliente y un Host (N6, parte 2a: texto). Alcance: líneas 93-106; decisiones del 15 de diciembre de 2026 en la sección 5. Las fotos antes del contrato llegan en la parte 2b; el chat libre con archivos, después del pago (N8).

- Reglas puras: `lib/domain/chat.ts` (con sus tests)
- Servidor: `lib/server/chat.ts`; acciones en `app/[locale]/(app)/chat-actions.ts`
- Tablas: `messages` y `message_blocks`, más el contador y las marcas de lectura de `conversations` (migración `20261215191528_chat.sql`)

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

## Tiempo real

- Un trigger (`private.broadcast_message`, `security definer`) emite cada mensaje guardado con `realtime.send` en el canal privado `conversation:<id>`, con el contador ya actualizado.
- Una política sobre `realtime.messages` deja recibir ese canal solo a las dos personas de la conversación. No hay política de insert: el navegador no emite.
- El navegador se une con `private: true` después de `realtime.setAuth()`. Al reconectarse recarga la página desde el servidor, porque Realtime no repite lo que pasó mientras estuvo desconectado.
- **[Persona]** En el panel de Realtime de cada proyecto (dev, staging y producción), desactivar el acceso a canales públicos para que solo funcionen los privados.

## Panel: Mensajes bloqueados

Decisión del 15 de diciembre: `/admin/messages` lista las conversaciones con más de 3 bloqueos y alguno sin revisar, primero la del bloqueo sin revisar más antiguo. Solo admin y soporte (alcance 197); finanzas no ve el contenido del chat.

- El detalle muestra solo los mensajes tapados: el texto original, lo que se mostró, quién lo escribió y qué se detectó.
- "Marcar revisada" pide una nota, marca revisados todos los bloqueos pendientes y escribe `chat.blocks.review` en `audit_log`, en la misma transacción.
- Si la conversación vuelve a tener un bloqueo, regresa a la cola.
- Suspender cuentas reincidentes llega con la gestión de usuarios (N12).

## Pantallas

- **Mensajes** en Modo Cliente (`/account/messages`, pestaña de Mi cuenta y menú) y en Modo Host (`/host/messages`, menú): una fila por conversación, la más reciente primero, con el último mensaje y cuántos hay sin leer.
- **Conversación** (`/account/messages/<id>` y `/host/messages/<id>`): con quién es, el aviso verde de Pago Protegido, las solicitudes de la pareja, los mensajes (la lista se desplaza dentro de su caja) y el campo para escribir con el botón coral "Enviar". Ctrl + Enter también envía. Los mensajes se muestran en su idioma original.
- Desde Solicitudes (Cliente y Host) cada solicitud tiene "Abrir el chat".

## Seguridad

- El navegador no escribe `messages` ni `conversations`: solo tienen `grant select` para `authenticated`, y RLS deja leer a las dos personas de la conversación. `message_blocks` no tiene grants para el navegador.
- Enviar es una Server Action: autenticación (email verificado y onboarding), validación con Zod y autorización sobre la conversación bloqueada dentro de la transacción.
- `tests/rls/chat.rls.test.ts` lo prueba contra dev, incluido el canal privado: la pareja lo recibe y otra persona recibe "Unauthorized". `tests/e2e/chat.test.ts` prueba que un mensaje llega al otro navegador sin recargar.
