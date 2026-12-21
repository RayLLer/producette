# Cotizaciones

La cotización formal del Host al Cliente (N7). Decisiones del 21 de diciembre de 2026 en la sección 5 del alcance.

- **Parte 7a** (esta): enviar desde una solicitud o desde el chat, la tarjeta en el chat, retirar, "Vista" y el vencimiento.
- **Parte 7b**: aceptar, rechazar y contraofertar, y la respuesta del Host a la contraoferta.
- **Parte 7c**: "Mis cotizaciones", favoritas y la cotización automática de la Reserva Inmediata.

Dónde está cada pieza:

- Reglas puras: `lib/domain/quotes.ts`, con sus tests (estados, líneas, montos, horario, cotizaciones en paralelo, contraoferta). Plazos en `lib/domain/deadlines.ts` (`quoteValidUntil`, `counterOfferDueAt`).
- Servidor: `lib/server/quotes.ts`. Acciones en `app/[locale]/(app)/host/quotes/actions.ts`.
- Tablas: `quotes` y `quote_lines`, y `messages.quote_id` (migración `20261221152155_quotes.sql`).
- Pantallas: `/host/quotes/new` (`components/quotes/quote-form.tsx`) y la tarjeta del chat (`components/quotes/quote-card.tsx`).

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
| `accepted` / `rejected` | El Cliente la aceptó o la rechazó (7b). |
| `withdrawn` | El Host la retiró, o se retiró sola al enviar otra para la misma publicación con horario superpuesto. |
| `expired` | Venció sin respuesta. |
| `converted` | Se convirtió en contrato (N8). |

Las transiciones permitidas, y quién puede hacer cada una, están en `transition()` de `lib/domain/quotes.ts`. El servidor siempre bloquea la fila antes de cambiarla.

## Validez

El Host elige de 1 a 7 días (7 por defecto). `valid_until` es lo que llegue primero de dos cosas:

- esos días, contados desde el envío;
- 24 h antes del inicio.

Si eso ya pasó al enviar, responde `tooSoon`. Los días se escalan con `DEADLINE_SCALE`; el corte de 24 h no ([plazos.md](plazos.md)).

El proceso `expire-quotes` corre en `sweep` cada minuto. Pasa a `expired` las `sent` y `viewed` cuyo `valid_until` ya pasó, en lotes con `FOR UPDATE SKIP LOCKED` y con la condición de estado repetida en el `UPDATE`. Mientras tanto, la tarjeta ya muestra "Vencida" si el plazo pasó. En la misma transacción avisa a las dos partes (ver Avisos).

## Varias a la vez

Una conversación puede tener varias cotizaciones activas, por ejemplo para dos publicaciones o dos fechas. Una cotización nueva para la misma publicación con horario superpuesto retira sola las anteriores activas (`quotesToWithdraw`), en la misma transacción.

## En el chat

- Cada cotización es un mensaje con `quote_id` y sin texto, así que conserva su lugar en la conversación y llega por el mismo canal de Realtime.
- La tarjeta la arma el servidor para cada lado. El Cliente ve el precio, el Pago Protegido y el total. El Host ve además la comisión, lo que recibe y cuánto paga el Cliente. Con la tarjeta del Cliente nunca viajan la comisión ni el neto del Host.
- **Contador:** enviar una cotización pone el contador de mensajes en 0. Eso reabre un chat en pausa ([chat.md](chat.md)).
- **Retirar:** el Host puede retirar la cotización mientras está activa, con confirmación.
- **Cambios de estado:** el trigger `quotes_broadcast_status` emite el evento `quote` (`{id, status}`) en el canal `conversation:<id>`. Las dos páginas abiertas recargan las tarjetas desde el servidor.
- **Bandeja:** si el último mensaje es una cotización, la bandeja muestra "Cotización".

## Avisos

| Evento | A quién | Campana | Email |
| --- | --- | --- | --- |
| Cotización recibida (`quote-received`) | Cliente | Sí | Sí |
| Cotización retirada por el Host (`quote-withdrawn`) | Cliente | Sí | No |
| Cotización vencida sin respuesta (`quote-expired`) | Cliente | Sí | Sí |
| La misma, contada al Host (`quote-expired-host`) | Host | Sí | Sí: puede enviar una nueva |

El retiro automático, cuando una cotización nueva reemplaza a otra, no manda aviso aparte: el Cliente ya recibe el de la nueva.

## Seguridad

- **Escrituras:** el navegador no escribe `quotes` ni `quote_lines`; no tienen grants de escritura. Enviar y retirar son Server Actions: sesión con onboarding, Zod, y autorización sobre la conversación y la cotización bloqueadas dentro de la transacción.
- **Lecturas:** RLS deja leer al Host sus cotizaciones y al Cliente las que no son borrador. El grant de `quotes` es por columna: `authenticated` no puede leer `platform_fee_cents`, `host_net_cents` ni `applied_platform_bps`. Las tarjetas del Host salen del servidor.
- **Pruebas:**
  - `tests/rls/quotes.rls.test.ts` prueba contra dev el envío, los errores, "Vista", el retiro, el vencimiento, qué columnas lee cada quien y el evento de Realtime.
  - `tests/e2e/quotes.test.ts` prueba el recorrido en dos navegadores.
