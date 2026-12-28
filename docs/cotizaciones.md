# Cotizaciones

La cotización formal del Host al Cliente (N7). Decisiones del 21 de diciembre de 2026 en la sección 5 del alcance.

- **Parte 7a**: enviar desde una solicitud o desde el chat, la tarjeta en el chat, retirar, "Vista" y el vencimiento.
- **Parte 7b**: aceptar, rechazar y contraofertar, y la respuesta del Host a la contraoferta.
- **Parte 7c**: "Mis cotizaciones", favoritas y la cotización automática de la Reserva Inmediata.

Dónde está cada pieza:

- Reglas puras: `lib/domain/quotes.ts`, con sus tests (estados, líneas, montos, horario, cotizaciones en paralelo, contraoferta). Plazos en `lib/domain/deadlines.ts` (`quoteValidUntil`, `counterOfferDueAt`).
- Servidor: `lib/server/quotes.ts`. Acciones: enviar y retirar en `app/[locale]/(app)/host/quotes/actions.ts`; responder en `app/[locale]/(app)/quote-actions.ts`.
- Tablas: `quotes` y `quote_lines`, y `messages.quote_id` (migración `20261221152155_quotes.sql`); el motivo del rechazo (migración `20261221193016_quote_responses.sql`).
- Pantallas: `/host/quotes/new` (`components/quotes/quote-form.tsx`), la tarjeta del chat (`components/quotes/quote-card.tsx`) y "Mis cotizaciones": `/account/quotes` y `/host/quotes` (`components/quotes/quote-list.tsx`).

## Antes de cotizar

Enviar una cotización es una acción con dinero, así que el Host necesita dos cosas:

- la identidad verificada (`accounts.identity_verified_at`);
- la cuenta de cobro de Stripe con `transfers_status = 'active'` (`host_stripe_accounts`).

Si le falta algo, la página de cotizar lo explica y enlaza a Verificación o a Cobros. El servidor lo comprueba otra vez al enviar y responde `notVerified` o `payoutsNotReady`.

## Desde dónde se cotiza

| Origen | Cómo se llega | Publicación, fecha y horas |
| --- | --- | --- |
| Una solicitud abierta | "Cotizar" en la solicitud (`/host/requests/<id>`) o en su tarjeta del chat | Los de la solicitud, solo lectura. El servidor los toma de la solicitud e ignora lo que mande el navegador. Para otras horas, el Host cotiza desde el chat. |
| El chat | "Enviar cotización", siempre visible para el Host, también con el chat en pausa | El Host los elige. Valen las reglas de una solicitud: inicio entre 48 h y 3 meses desde ahora, en punto o y media, de 1 a 24 horas y dentro del horario semanal de la publicación. |

En los dos casos el horario tiene que estar libre en la publicación (`canBook`), y la publicación tiene que estar publicada y ser del Host.

Al cotizar una solicitud, la solicitud pasa a `quoted` y se cierra. La cotización cuenta como respuesta: guarda `responded_at` en las solicitudes abiertas de la conversación que esperaban respuesta, también en la cotizada ([solicitudes.md](solicitudes.md)).

## Precio

El formulario sale con líneas del catálogo de la publicación:

- horas × precio por hora;
- la limpieza, si la publicación la tiene.

El Host puede cambiar cantidades y precios y quitar líneas. También puede agregar:

- el precio por día, que reemplaza a la línea de horas;
- horas extra;
- extras y descuentos, con descripción obligatoria.

Hay como máximo 20 líneas, con una cantidad entera de 1 a 999 y un precio mayor que 0. El descuento resta.

- **Total:** la suma de las líneas es el precio, antes del 5% del Cliente. Debe ser de al menos $1 (`MIN_QUOTE_CENTS`).
- **Comisiones:** el servidor las calcula con `lib/domain/fees.ts`, con las tasas vigentes de `fee_settings`, la tasa del Host (`profiles.host_fee_bps`), si es fundador y si el Cliente llegó por su enlace. Guarda en la fila el precio, el 5% del Cliente, el total, la comisión, el neto y las tasas aplicadas.
- **Lo que manda el navegador:** solo las líneas. Ningún total ni comisión llega desde el navegador.
- **El resumen del formulario:** usa la misma función con las tasas del Host para ese Cliente.

## Estados

| Estado | Significado |
| --- | --- |
| `draft` | Borrador. Lo usará la cotización automática (7c); el Cliente no lo ve. |
| `sent` | Enviada. |
| `viewed` | Vista: el Cliente abrió la conversación (o la tenía abierta cuando llegó). |
| `countered` | El Cliente contraofertó (7b). |
| `accepted` / `rejected` | El Cliente la aceptó o la rechazó (7b). Aceptada sigue así mientras su contrato espera firmas y pago ([contratos.md](contratos.md)). |
| `withdrawn` | El Host la retiró, o se retiró sola al enviar otra para la misma publicación con horario superpuesto. |
| `expired` | Venció sin respuesta, o venció su contrato sin completarse (N8, evento `lapse`). |
| `converted` | Contrato firmado y pagado (N8, parte 8b). |

Las transiciones permitidas, y quién puede hacer cada una, están en `transition()` de `lib/domain/quotes.ts`. El servidor siempre bloquea la fila antes de cambiarla.

## Validez

El Host elige de 1 a 7 días (7 por defecto). `valid_until` es lo que llegue primero de dos cosas:

- esos días, contados desde el envío;
- 24 h antes del inicio.

Si eso ya pasó al enviar, responde `tooSoon`. Los días se escalan con `DEADLINE_SCALE`; el corte de 24 h no ([plazos.md](plazos.md)).

El proceso `expire-quotes` corre en `sweep` cada minuto. Pasa a `expired` las `sent` y `viewed` cuyo `valid_until` ya pasó, en lotes con `FOR UPDATE SKIP LOCKED` y con la condición de estado repetida en el `UPDATE`. Mientras tanto, la tarjeta ya muestra "Vencida" si el plazo pasó. En la misma transacción avisa a las dos partes (ver Avisos).

## Respuestas (7b)

Mientras la cotización está Enviada o Vista y no pasó su fecha, el Cliente responde desde la tarjeta. Cada respuesta bloquea la conversación y luego la cotización, en una sola transacción.

| Respuesta | Qué pasa |
| --- | --- |
| **Aceptar** | Se comprueba de nuevo que las dos cuentas siguen activas, que la publicación sigue publicada y que el horario sigue libre (`notFree`, `listingUnavailable`). La cotización queda Aceptada y se retiran las otras activas de la conversación para la misma publicación con horario superpuesto. En la misma transacción nace el contrato, que bloquea las horas más el margen ([contratos.md](contratos.md)); si otra reserva ya las tomó, no acepta (`notFree`). |
| **Rechazar** | Motivo opcional (`price`, `dates`, `foundOther`, `other`) y nota opcional de hasta 500 caracteres. Se guardan en `reject_reason` y `reject_note`, y las dos partes los ven en la tarjeta. |
| **Contraofertar** | El Cliente escribe otro precio antes del 5% (más alto o más bajo, pero distinto), una nota opcional y, si quiere, otro texto para la cláusula adicional. Es una fila nueva con `kind = 'counter'`, `previous_quote_id` y `version` + 1, con la misma publicación, horario y título. Se cobra a las tasas congeladas de la cotización (`feesAtRates` de `lib/domain/fees.ts`), no a las vigentes. La cotización queda en Contraoferta. |

**La contraoferta:**

- Aparece como tarjeta nueva en el chat, enviada por el Cliente, con "Responde a la cotización #…, de $…". No cuenta para el límite de 20 mensajes.
- El Host tiene 24 h para responder, nunca después de 24 h antes del inicio (`counterOfferDueAt`). Se guarda en `valid_until`.
- Queda Vista cuando el Host abre la conversación.
- **Aceptar contraoferta:** hace las mismas comprobaciones que aceptar una cotización y queda Aceptada al precio del Cliente.
- **Declinar:** termina la ronda. La contraoferta queda Rechazada, la cotización sigue cerrada y el Host puede enviar una nueva.
- Hay una sola contraoferta por cotización (índice único `quotes_one_counter_idx`).
- Si vence sin respuesta, `expire-quotes` la pasa a Vencida y avisa a los dos.

## Varias a la vez

Una conversación puede tener varias cotizaciones activas, por ejemplo para dos publicaciones o dos fechas. Enviar una cotización nueva o aceptar una (o una contraoferta) retira solas las otras activas de la misma publicación con horario superpuesto (`quotesToWithdraw`), en la misma transacción.

## En el chat

- Cada cotización es un mensaje con `quote_id` y sin texto, así que conserva su lugar en la conversación y llega por el mismo canal de Realtime.
- La tarjeta la arma el servidor para cada lado. El Cliente ve el precio, el Pago Protegido y el total. El Host ve además la comisión, lo que recibe y cuánto paga el Cliente. Con la tarjeta del Cliente nunca viajan la comisión ni el neto del Host.
- **Contador:** enviar una cotización pone el contador de mensajes en 0. Eso reabre un chat en pausa ([chat.md](chat.md)).
- **Retirar:** el Host puede retirar la cotización mientras está activa, con confirmación.
- **Botones:** el Cliente ve Aceptar, Contraofertar y Rechazar en una cotización abierta. El Host ve Retirar en su cotización, y Aceptar contraoferta o Declinar en una contraoferta. Contraofertar y Rechazar abren su formulario dentro de la tarjeta. Ninguno es coral: el botón coral de la pantalla es "Enviar" del chat.
- **Cambios de estado:** el trigger `quotes_broadcast_status` emite el evento `quote` (`{id, status}`) en el canal `conversation:<id>`. Las dos páginas abiertas recargan las tarjetas desde el servidor.
- **Bandeja:** si el último mensaje es una cotización, la bandeja muestra "Cotización".

## Mis cotizaciones (7c)

- **Una fila por negociación:** la cotización y, si el Cliente contraofertó, su contraoferta. Manda la última versión: su precio y su estado (`negotiationStatus`); una contraoferta abierta se ve como "Contraoferta". Las abiertas van primero, y dentro de cada grupo la de actividad más reciente.
- **Filtros** (`?f=`, enlaces que funcionan sin JavaScript): todas, activas (enviada, vista, contraoferta), aceptadas (aceptada, convertida), cerradas (rechazada, retirada, vencida) y, solo para el Cliente, favoritas. Cada uno muestra cuántas hay.
- **Montos:** el Cliente ve el total con el 5%; el Host, lo que recibe y el precio. Con las filas del Cliente nunca viaja el neto del Host.
- **Acciones:** cada fila abre su conversación. Aceptar, contraofertar, rechazar, retirar y responder la contraoferta siguen en la tarjeta del chat.
- **Favoritas:** la estrella marca `client_favorite_at` en la cotización (no en la contraoferta). No cambia el estado ni avisa a nadie. Está en la fila y en la cabecera de la tarjeta del Cliente. Solo el Cliente de la cotización puede marcarla (`setQuoteFavorite`).
- **Menú:** "Mis cotizaciones" en Modo Cliente (también en las pestañas de la cuenta) y "Cotizaciones" en Modo Host.

## Reserva Inmediata (7c)

- **Dónde se ofrece:** en la ficha de una publicación con Reserva Inmediata, tarifa por hora y la cuenta de cobro del Host habilitada (`PublicListing.instantBook`). Si falta la cuenta de cobro, la ficha no la ofrece.
- **Cuándo:** con el inicio al menos 10 días después (`instantBookEligible`, `INSTANT_BOOK_MIN_DAYS`). Para fechas antes de eso el mismo formulario envía una solicitud normal y avisa desde qué día se puede reservar al instante.
- **Precio:** las líneas de catálogo (`catalogLines`): las horas por la tarifa por hora, más la limpieza si la publicación la cobra. La tarifa por día no se aplica sola. Comisiones con `calculateFees` y las tasas vigentes, congeladas en la fila. El formulario muestra el precio, el 5% y el total; el servidor los vuelve a calcular.
- **Qué se crea** (`createInstantQuote`, en la misma transacción que la solicitud):
  - una cotización Aceptada a nombre del Host, con el título de la publicación;
  - la solicitud, que queda cotizada y respondida;
  - la tarjeta en el chat, con el contador de mensajes en 0;
  - el contrato, con la firma anticipada del Host si aceptó la plantilla vigente ([contratos.md](contratos.md));
  - el aviso `instant-booking` al Host, con email (dice si su firma ya quedó o si debe firmar en 12 h).
  Todo corre en un savepoint: si las horas no se pueden bloquear (por ejemplo, el margen choca con otro bloqueo), se deshace y queda la solicitud normal. También retira las cotizaciones activas superpuestas de la pareja, como cualquier aceptación. El Cliente va directo a la conversación. El Host no recibe el aviso de solicitud nueva.
- **Si no se cumple algo** al enviar (fecha antes de 10 días, cuenta de cobro deshabilitada, Reserva Inmediata apagada), sale una solicitud normal con su aviso de siempre.

## Avisos

| Evento | A quién | Campana | Email |
| --- | --- | --- | --- |
| Cotización recibida (`quote-received`) | Cliente | Sí | Sí |
| Cotización retirada por el Host (`quote-withdrawn`) | Cliente | Sí | No |
| Cotización vencida sin respuesta (`quote-expired`) | Cliente | Sí | Sí |
| La misma, contada al Host (`quote-expired-host`) | Host | Sí | Sí: puede enviar una nueva |
| Cotización aceptada (`quote-accepted`) | Host | Sí | Sí |
| Cotización rechazada, con el motivo si lo hay (`quote-rejected`) | Host | Sí | Sí |
| Contraoferta recibida (`quote-countered`) | Host | Sí | Sí: 24 h para responder |
| Contraoferta aceptada (`counter-accepted`) | Cliente | Sí | Sí |
| Contraoferta declinada (`counter-declined`) | Cliente | Sí | Sí |
| Contraoferta vencida sin respuesta (`counter-expired`) | Cliente | Sí | Sí |
| La misma, contada al Host (`counter-expired-host`) | Host | Sí | Sí |
| Reserva Inmediata (`instant-booking`) | Host | Sí | Sí: el siguiente paso es el contrato |

El retiro automático, cuando una cotización nueva reemplaza a otra, no manda aviso aparte: el Cliente ya recibe el de la nueva.

## Seguridad

- **Escrituras:** el navegador no escribe `quotes` ni `quote_lines`; no tienen grants de escritura. Enviar, retirar y responder son Server Actions: sesión con onboarding, Zod, y autorización sobre la conversación y la cotización bloqueadas dentro de la transacción.
- **Lecturas:** RLS deja leer al Host sus cotizaciones y al Cliente las que no son borrador. El grant de `quotes` es por columna: `authenticated` no puede leer `platform_fee_cents`, `host_net_cents` ni `applied_platform_bps`. Las tarjetas del Host salen del servidor.
- **Pruebas:**
  - `tests/rls/quotes.rls.test.ts` prueba contra dev el envío, los errores, "Vista", el retiro, el vencimiento, las respuestas de las dos partes con sus avisos, la Reserva Inmediata y cuándo vuelve a ser una solicitud normal, "Mis cotizaciones" y las favoritas, qué columnas lee cada quien y el evento de Realtime.
  - `tests/e2e/quotes.test.ts` prueba los recorridos en dos navegadores: enviar y retirar; contraofertar y aceptar la contraoferta; rechazar con motivo y aceptar; reservar con Reserva Inmediata desde la ficha, verla en "Mis cotizaciones" de los dos y marcarla favorita. También abre los formularios de la tarjeta en un teléfono.
