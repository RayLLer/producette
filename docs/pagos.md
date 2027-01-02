# Pagos

El Pago Protegido de cada reserva (N8, parte 8b). Alcance: líneas 133, 138 y la sección 5 (decisiones del 28 de diciembre de 2026 y del 2 de enero de 2027). La liberación al Host, los reembolsos y las disputas llegan en N9 a N11.

- **Parte 8b1** (esta): el Cliente firma y paga; el webhook marca el pago; a las 24 h, sweep pregunta a Stripe antes de vencer.
- **Parte 8b2**: la dirección exacta, el chat libre con PDF y las listas de "Mis reservas".

Dónde está cada pieza:

- Reglas puras: `lib/domain/payments.ts` (estado desde el PaymentIntent, decisión a las 24 h, gracia de 30 min, `transfer_group` e idempotencia), con sus tests.
- Servidor: `lib/server/payments.ts` (`startClientPayment`, `handlePaymentIntentEvent`, `settleDuePayments`).
- Tabla: `payments` (migración `20270102135118_payments.sql`). Sin grants para el navegador.
- Pantalla: el formulario "Firmar y pagar" en `/contracts/<id>` (`components/contracts/pay-form.tsx`) y el enlace "Firmar y pagar" en la tarjeta de la cotización del chat.

## Cómo paga el Cliente

El Payment Element se crea **sin PaymentIntent** (modo diferido): muestra el formulario de tarjeta con el total que el servidor dibujó, sin guardar nada todavía. Al pulsar "Firmar y pagar":

1. Stripe.js valida los campos (`elements.submit()`).
2. La acción `startPaymentAction` llama a `startClientPayment`, que, con el contrato bloqueado:
   - comprueba que es el Cliente del contrato, que no venció, que el PDF existe y que el Host puede recibir transferencias (`transfers_status = 'active'`; si no, `hostNotReady`);
   - si todavía no firmó: valida el nombre completo y la casilla, exige su verificación de identidad y guarda su firma (nombre, fecha, IP, navegador, verificación y hash del PDF). El contrato pasa a `awaiting_payment`;
   - crea la fila de `payments` con los montos congelados de la cotización.
3. Después, fuera de la transacción, crea el PaymentIntent (o devuelve el que ya existe) y responde solo con su client secret.
4. Stripe.js confirma el pago (`confirmPayment`, `redirect: 'if_required'`). La página muestra "Confirmando tu pago".

Si la tarjeta se rechaza o se cierra la pestaña, el Cliente vuelve a pulsar y recibe **el mismo** PaymentIntent, sin firmar otra vez.

### El PaymentIntent

| Campo | Valor |
| --- | --- |
| `amount` | `client_total_cents` de la cotización (precio + 5 %). Nunca viene del navegador. |
| `allowed_payment_method_types` | `['card']`. Apple Pay y Google Pay aparecen como billeteras de tarjeta. Sin ACH. |
| `setup_future_usage` | `on_session`: Stripe guarda la tarjeta para cargos que el Cliente confirme después (N9). El formulario lo avisa, sin casilla. |
| `transfer_group` | `contract_<id>`: la liberación (N9) transfiere con este grupo y `source_transaction`. |
| `metadata` | Solo ids: `contract_id`, `payment_id`, `quote_id`. |
| Idempotencia | `pi-<payment_id>`. |

Nunca `application_fee_amount` ni `capture_method: 'manual'`: Stripe captura al confirmar.

## El webhook marca el pago

`handlePaymentIntentEvent` recibe `payment_intent.succeeded`, `processing`, `requires_action`, `payment_failed` y `canceled` por `lib/server/stripe/dispatch.ts` (idempotente por `stripe_events`). Con la fila del pago bloqueada:

- ignora un PaymentIntent que no creó Producette (el `payment_id` de metadata debe coincidir);
- un pago terminado (`succeeded` o `canceled`) nunca vuelve atrás, aunque los eventos lleguen desordenados;
- `succeeded`: guarda el cargo (`stripe_charge_id`, el `source_transaction` de N9) y la tarjeta; el contrato pasa a `paid`, la cotización a Convertida, y los dos reciben aviso con email (`contract-paid`, `contract-paid-host`);
- un rechazo deja el pago `pending` con el código corto (`last_error_code`, por ejemplo `generic_decline`), que la página muestra como "Tu último intento de pago no se completó".

La confirmación en el navegador no cambia nada en la base. La página se actualiza sola cuando el trigger de contratos transmite el cambio por Realtime.

## A las 24 h

`expireContracts` ya no vence los contratos `awaiting_payment`. Los toma `settleDuePayments` (sweep, `settle-payments`), que, para cada contrato pasado de `expires_at`, pregunta a Stripe (decisión del 2 de enero de 2027, `settleAtExpiry`):

| Estado en Stripe | Qué hace |
| --- | --- |
| `succeeded` | Lo marca pagado (el webhook después no cambia nada). |
| `processing` o `requires_action` | Espera, hasta 30 minutos más (`PAYMENT_GRACE_MINUTES`). |
| Cualquier otro, o pasada la gracia | Cancela el PaymentIntent (`cancellation_reason: 'abandoned'`) y vence el contrato como cualquier otro. |
| Sin PaymentIntent | Vence el contrato. Si la fila del pago existe pero su PaymentIntent todavía se está creando, espera la misma gracia. |

Las llamadas a Stripe van fuera de las transacciones. Cada contrato se aplica después con su fila bloqueada (`FOR UPDATE SKIP LOCKED`): si otro sweep lo tiene, lo salta. Si cancelar falla porque se cobró en ese instante, vuelve a leer el PaymentIntent y lo marca pagado.

Un cobro sobre un contrato ya vencido no debería ocurrir, porque el PaymentIntent se cancela antes de vencer. Si ocurre, el pago queda `succeeded`, el contrato sigue vencido y el log guarda solo los ids, para que el panel lo reembolse (N11).

## Seguridad

- Solo el servidor escribe `payments`. El navegador no tiene ningún grant sobre la tabla.
- Sin `ON DELETE CASCADE` desde usuarios: los pagos se guardan 7 años.
- Producette nunca ve datos de tarjeta: solo el Payment Element.
- Ni nombres ni emails en la metadata de Stripe ni en los logs.
- Tests:
  - `lib/domain/payments.test.ts`: estados, decisión a las 24 h, gracia.
  - `tests/rls/contracts.rls.test.ts`, contra dev y la sandbox de Stripe:
    - la firma del Cliente, sus errores y el PaymentIntent (monto, tarjeta, `on_session`, `transfer_group`, metadata);
    - que el navegador no lee `payments`;
    - el webhook, repetido y desordenado;
    - una tarjeta rechazada y el reintento;
    - las 24 h: cancela y vence, o marca pagado.
  - `tests/e2e/contracts.test.ts`: el Cliente paga en un teléfono con la tarjeta 4242, la prueba envía el webhook firmado dos veces y la página pasa a pagada sin recargar.

## Probar en dev

1. `npm run dev` y, en otra terminal, `npm run stripe:listen` (reenvía los eventos de la sandbox a `/api/webhooks/stripe`).
2. Con un contrato firmado por el Host, el Cliente verifica su identidad y paga con `4242 4242 4242 4242`, cualquier fecha futura y cualquier CVC.
3. Tarjetas útiles: `4000 0000 0000 0002` (rechazada) y `4000 0025 0000 3155` (pide 3-D Secure).
4. Para probar las 24 h sin esperar, usa `DEADLINE_SCALE` y `npm run sweep`.

## Pendiente fuera del código

- **Apple Pay y Google Pay** necesitan el dominio registrado en Stripe como dominio de pago (Paso 9, con el dominio final) y las dos billeteras activas en el panel de Stripe. En localhost no aparecen.
