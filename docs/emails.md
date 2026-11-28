# Emails

Cómo envía emails Producette, cómo se evita escribirle a personas reales fuera de producción y cómo se configuran los emails de Supabase Auth.

| Pieza | Dónde |
| --- | --- |
| Única vía de envío | `lib/server/email.ts` (`sendEmail`) |
| Reglas puras: lista permitida, reintentos, idioma | `lib/domain/email-rules.ts` |
| Plantillas de React Email | `emails/`, con los textos en `messages/*.json` → `Emails` |
| Cola de emails críticos | tabla `email_outbox` + `lib/server/emails/outbox.ts` |
| Plantillas de Auth (confirmación, recuperación) | `supabase/templates/` |

## 1. Envío: `sendEmail`

Todo email de la aplicación pasa por `sendEmail`. Ningún otro archivo importa `resend`.

- **Clave de idempotencia obligatoria**, con la forma `<evento>/<id>`. Por ejemplo, `contract-ready/9f1c…`. Resend no envía dos veces la misma clave dentro de 24 h.
- **Idioma**: siempre el del destinatario (`accounts.preferred_locale`), nunca el de quien provoca el email.
- **Errores**: el SDK de Resend no lanza excepciones; `sendEmail` convierte cada error en `EmailError`, con un código corto e indicando si se puede reintentar. Se reintentan los límites y la cuota (429), los errores del servidor (5xx) y los fallos de red. Los errores de validación o de configuración no se reintentan.
- **Variables**: `RESEND_API_KEY` y `EMAIL_FROM`, por ejemplo `Producette <noreply@producette.com>`. En producción la aplicación no arranca sin ellas (`lib/env.ts`).

## 2. Fuera de producción: `EMAIL_ALLOWLIST`

El plan Free de Resend permite 100 emails al día entre todos los entornos, y en dev y staging no queremos escribirle a nadie real. Por eso, fuera de producción, `sendEmail` **solo envía a destinatarios de `EMAIL_ALLOWLIST`**. Los demás:

- no se envían;
- quedan en el log del servidor como `[email] blocked outside production: <clave>`, sin la dirección ni el contenido;
- en la cola, la fila queda como `skipped`, con `skip_reason = 'not_in_allowlist'`.

Formato de `EMAIL_ALLOWLIST`: entradas separadas por comas, punto y coma o espacios.

| Entrada | Permite |
| --- | --- |
| `tu@gmail.com` | Esa dirección y sus alias con `+`: `tu+cliente1@gmail.com`, que son los usuarios del seed |
| `@producette.com` | Cualquier dirección de ese dominio |

Una lista vacía no permite a nadie.

**Excepción importante**: los emails de **Supabase Auth** (confirmación y recuperación) no pasan por `sendEmail`. Los envía Supabase directamente por el SMTP de Resend, así que la lista permitida **no** los filtra.

Para probar el envío en local:

```
npm run dev
npm run email:test -- tu@gmail.com        # en español; se envía si está en la lista
npm run email:test -- tu@gmail.com en     # en inglés
npm run email:test -- otra@example.com    # fuera de la lista: {"status":"blocked"} y una línea en el log
```

## 3. Emails que no pueden perderse: `email_outbox`

Contrato listo, pago confirmado, liberación, reembolso y disputa **no se envían directamente desde la acción**. El flujo es este:

1. La acción del servidor llama a `enqueueEmail(tx, { template, toUserId, dedupeKey, props })` **dentro de la misma transacción** que cambia el estado. Si la transacción se deshace, no queda email; si se confirma, el email saldrá. Encolar dos veces el mismo `dedupeKey` no duplica nada.
2. Cada minuto, `sweep` ejecuta el proceso `send-email-outbox`:
   - Toma hasta 20 filas pendientes con `FOR UPDATE SKIP LOCKED` y las reserva 2 minutos (`lease_until`).
   - Envía cada una **fuera de la transacción**, con la clave `outbox/<id>`. Si la función se corta a mitad, el reintento no manda el email dos veces.
   - Lee el email y el idioma del destinatario al momento de enviar: si la cuenta fue anonimizada, la fila queda `skipped`.
3. Resultado de cada fila:

| Estado | Cuándo |
| --- | --- |
| `sent` | Resend aceptó el email (`resend_id`, `sent_at`) |
| `pending` | Error reintentable: espera 1, 2, 4… minutos, hasta 1 hora entre intentos |
| `failed` | Error no reintentable, o 8 intentos agotados. Hay que revisarlo a mano |
| `skipped` | Fuera de la lista permitida, o cuenta anonimizada (`skip_reason`) |

Para agregar un email nuevo: crea la plantilla en `emails/`, regístrala en `EMAIL_TEMPLATES` (`emails/index.ts`) y agrega sus textos a `messages/es.json` y `messages/en.json`, en `Emails`.

Revisar la cola en dev:

```sql
select template, status, attempts, last_error, skip_reason, created_at
from public.email_outbox order by created_at desc limit 20;
```

## 4. Emails de Supabase Auth

Supabase Auth envía la confirmación de registro y la recuperación de contraseña con sus propias plantillas (formato Go, no React Email). Las plantillas están en `supabase/templates/` y se **pegan a mano** en cada proyecto: dev y staging ahora, producción en el Paso 9.

Requisito: Resend configurado como SMTP propio del proyecto (Authentication → Emails → SMTP Settings). Sin SMTP propio, Supabase no deja editar las plantillas.

| Archivo | Plantilla en Supabase | Asunto (se pega tal cual) |
| --- | --- | --- |
| `confirmation.html` | Confirm sign up | `{{ if and .Data.locale (eq .Data.locale "en") }}Confirm your email{{ else }}Confirma tu email{{ end }}` |
| `recovery.html` | Reset password | `{{ if and .Data.locale (eq .Data.locale "en") }}Reset your password{{ else }}Restablece tu contraseña{{ end }}` |

El asunto admite la misma condición que el cuerpo, así que cada persona lo recibe en su idioma (comprobado en dev el 28 de noviembre de 2026).

Pasos, en cada proyecto:

1. Authentication → Emails → Templates → elige la plantilla.
2. Pega el **asunto** de la tabla, completo, con la condición incluida.
3. Pega el **contenido completo** del archivo en el cuerpo (el bloque `{{/* … */}}` del principio es un comentario y no aparece en el email).
4. Guarda.

Cómo funcionan:

- **Idioma**: según `locale` en los metadatos del usuario, que el formulario de registro guarda tomando la cookie de idioma del sitio o el idioma del navegador. Sin `locale`, o con cualquier valor que no sea `en`, el email sale en español.
- **Enlace con `token_hash`**: funciona en cualquier navegador o dispositivo, no solo donde la persona se registró. `/auth/confirm` lo verifica, crea el cliente de Stripe y redirige a `/es` o `/en`. En la recuperación, la redirección va a `/auth/update-password`.
- El texto de recuperación dice que el enlace vence en 1 hora: es el valor por defecto de Supabase (Authentication → Providers → Email → Email OTP Expiration). Si se cambia allí, hay que cambiar también el texto.
