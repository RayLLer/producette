# Solicitudes de cotización

Primer contacto entre un Cliente y un Host (N6, parte 1). Alcance: líneas 31 y 89; decisiones del 15 de diciembre de 2026 en la sección 5.

- Reglas puras: `lib/domain/booking-requests.ts` (con sus tests)
- Servidor: `lib/server/booking-requests.ts`
- Tablas: `production_types`, `conversations` y `booking_requests` (migración `20261215133734_booking_requests.sql`)

## Qué pide el Cliente

Desde la ficha de una publicación, en el bloque de disponibilidad, el Cliente elige el día en el calendario y después:

- **Inicio**: cada media hora en la que caben las horas pedidas dentro de un tramo libre de ese día.
- **Horas**: enteras, desde el mínimo de la publicación hasta 24.
- **Personas**: de 1 a la capacidad de la locación (en servicios, hasta 999).
- **Tipo de producción**: de la lista que gestiona el admin en el panel (Catálogo → Tipos de producción).

El botón es "Solicitar cotización", el único coral de la ficha. Sin sesión, la ficha manda a entrar y, al volver, el formulario conserva lo elegido.

### Reglas

| Regla | Detalle |
| --- | --- |
| Antelación | El inicio debe estar al menos a 48 h y como mucho en el mismo día 3 meses después (hora de Miami). Dependen de la fecha del evento: no se escalan con `DEADLINE_SCALE`. |
| Horario | Las horas pedidas deben estar libres en ese momento: dentro del horario semanal y sin bloqueos ni reservas. Una solicitud no bloquea el horario; lo bloquea el contrato (N8). |
| Una abierta por publicación | Un Cliente tiene como mucho una solicitud abierta por publicación (índice único parcial). Puede tener otras en publicaciones distintas del mismo Host. |
| Publicación | Publicada, de un Host con identidad verificada, con horario semanal y que no sea del propio Cliente. |
| Conversación | Una sola por pareja Cliente–Host, aunque el Host tenga varias publicaciones. La crea la primera solicitud o el botón "Contactar al Host" ([chat.md](chat.md)). |

## Estados

| Estado | Cuándo |
| --- | --- |
| `open` | Enviada. Hasta `response_due_at` espera la respuesta del Host. |
| `declined` | El Host la declinó. Cuenta como respuesta. |
| `withdrawn` | El Cliente la retiró. |
| `expired` | Venció: `no_response` (sin respuesta en 24 h), `date_passed` (respondida, pero llegó su fecha sin cotización) o, desde la N8, `slot_taken` (un contrato tomó ese horario). |
| `quoted` | Se convirtió en cotización (N7). |

**Respuesta** (decisión del 15 de diciembre): cualquier acción del Host en la conversación dentro de las 24 h: un mensaje en el chat, declinarla o, desde la N7, una cotización. Responder guarda `responded_at`; un mensaje del Host marca todas las solicitudes abiertas de la conversación que esperaban respuesta. Una solicitud respondida sigue abierta hasta convertirse en cotización, ser declinada o retirada, o llegar su fecha.

Pasado el plazo sin respuesta, la solicitud ya no se puede declinar ni retirar, aunque el proceso de vencimiento todavía no la haya marcado.

## Plazo y vencimiento

- `response_due_at` = envío + `DEADLINE_HOURS.requestResponse` (24 h, escalado con `DEADLINE_SCALE`), guardado en la fila.
- El proceso `expire-booking-requests` corre en `sweep` cada minuto. Toma un lote con `FOR UPDATE SKIP LOCKED` y repite la condición de estado en el `UPDATE`.
  - `no_response`: el Cliente recibe campana y email ("Tu solicitud venció"); el Host, campana ("Venció una solicitud sin respuesta").
  - `date_passed`: sin avisos. Ya hubo respuesta y la conversación sigue.

## Avisos

| Evento | A quién | Campana | Email |
| --- | --- | --- | --- |
| Solicitud nueva | Host | Sí | Sí |
| Declinada | Cliente | Sí | Sí |
| Retirada | Host | Sí | No |
| Vencida sin respuesta | Cliente | Sí | Sí |
| Vencida sin respuesta | Host | Sí | No |

## Pantallas

- **Ficha** (`/listings/<slug>-<id>`): el formulario debajo del calendario. Si el día elegido está a menos de 48 h o a más de 3 meses, un aviso dice desde o hasta qué día se puede pedir.
- **Mis solicitudes** (`/account/requests`, pestaña de Mi cuenta y menú en Modo Cliente): primero las abiertas, con el plazo del Host, y el botón "Retirar la solicitud".
- **Solicitudes** (`/host/requests`, menú en Modo Host): primero las que esperan respuesta, por plazo. Cada una abre una página con lo pedido, el plazo y el perfil del Cliente (alcance 106): nombre "Nombre I.", identidad verificada, presentación y desde cuándo está en Producette. Desde ahí el Host abre el chat o declina. Cada solicitud también aparece como tarjeta en su conversación.

## Ranking: respuesta en 24 h

Decisión del 15 de diciembre: se calcula con el mismo ajuste bayesiano de las reviews, con m = 5:

(solicitudes respondidas en 24 h + 5 × tasa de la plataforma) / (solicitudes recibidas + 5)

- Cuentan las solicitudes de los últimos 12 meses cuyo plazo de respuesta ya se resolvió: respondidas, o vencidas sin respuesta. No cuentan las abiertas sin responder todavía ni las que el Cliente retiró antes de una respuesta.
- La tasa de la plataforma es la misma cuenta sobre todos los Hosts. Mientras la plataforma no tenga solicitudes, vale 1. Todos los Hosts reciben entonces lo mismo, así que no cambia el orden.
- Código: `adjustedResponseRate` en `lib/domain/ranking.ts`; los datos, en `hostInputs` de `lib/server/ranking.ts`.

## Seguridad

- El navegador no escribe `booking_requests` ni `conversations`: solo tienen `grant select` para `authenticated`, y RLS deja leer a las dos personas de la pareja. `production_types` es de lectura pública.
- Enviar, declinar y retirar son Server Actions: autenticación, validación con Zod y autorización sobre la fila bloqueada dentro de la transacción. `tests/rls/booking-requests.rls.test.ts` lo prueba contra dev.
