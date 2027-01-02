# Contratos

El contrato de cada reserva (N8). Alcance: líneas 128 a 136 y 302 a 307. Decisiones del 28 de diciembre de 2026 en la sección 5 del alcance.

- **Parte 8a** (esta): el contrato nace al aceptar; PDF inmutable con su hash; bloqueo de horas; firma del Host (a mano o anticipada con Reserva Inmediata); vencimiento a las 24 h.
- **Parte 8b**: verificación del Cliente, "Firmar y pagar" con Pago Protegido (8b1, `docs/pagos.md`) y lo que se abre después del pago (8b2).
- **Parte 8c**: reservas de varios días.

Dónde está cada pieza:

- Reglas puras: `lib/domain/contracts.ts` (estados, idioma, nombre de la firma) y `lib/domain/deadlines.ts` (`contractDeadlines`), con sus tests.
- Texto: `lib/domain/contract-template.ts` (`CONTRACT_TEXT` en español e inglés, `CONTRACT_TEMPLATE_VERSION`). Es un **borrador provisional**: el texto final lo da el abogado.
- PDF: `lib/server/contracts/render.tsx` (@react-pdf/renderer, fuentes Geist de `lib/server/contracts/fonts/`, licencia SIL OFL).
- Servidor: `lib/server/contracts/index.ts`. Después de la respuesta: `lib/server/contracts/after-response.ts`.
- Tablas: `contracts`, `contract_signatures` e `instant_book_consents` (migración `20261228185935_contracts.sql`). Bucket privado `contracts`.
- Pantallas: `/contracts/<id>` (página común, no cambia el modo), la franja del contrato en la tarjeta de la cotización del chat, la plantilla pública `/legal/contract` y la firma anticipada en el formulario de la publicación.
- PDF para descargar: `/api/contracts/<id>`, que redirige a una URL firmada de 2 minutos.

## Cuándo nace

En la misma transacción que acepta (`createContract`):

| Origen | Función |
| --- | --- |
| El Cliente acepta una cotización | `acceptQuote` |
| El Host acepta una contraoferta | `answerCounter` |
| Reserva Inmediata | `createInstantQuote` (dentro de `createBookingRequest`) |

Al nacer, el contrato:

1. **Bloquea las horas** con `blockBooking` (N4): la reserva más el margen de la publicación, guardado en el contrato (`buffer_minutes`, `blocked_until`). La restricción de exclusión impide dos reservas superpuestas; si las horas ya no están libres, la aceptación falla con `notFree` y no queda nada.
2. **Vence las solicitudes abiertas** de la publicación que se superponen con lo bloqueado (`expired_reason = 'slot_taken'`) y avisa a cada Cliente (`booking-request-slot-taken`, con email).
3. **Fija los plazos** (`contractDeadlines`): el Host firma en 12 h (`host_sign_due_at`) y todo vence a las 24 h (`expires_at`). Los dos se acortan si el inicio de la reserva llega antes. En dev se escalan con `DEADLINE_SCALE`.
4. **Elige el idioma**: el de las dos cuentas si coincide; si no, bilingüe, con la cláusula de que prevalece el inglés.

La cotización sigue Aceptada mientras el contrato espera. Pasa a Convertida con el pago (`docs/pagos.md`) o a Vencida si el contrato vence.

Las cotizaciones activas de **otros** Clientes sobre esas horas no se retiran: si alguno la acepta, falla con `notFree`.

## Estados

| Estado | Significado | Plazo |
| --- | --- | --- |
| `awaiting_host` | Espera la firma del Host. | `host_sign_due_at` (12 h) |
| `awaiting_client` | El Host firmó; el Cliente firma y paga. | `expires_at` (24 h) |
| `awaiting_payment` | El Cliente firmó; el pago está en curso. | `expires_at`, y hasta 30 min más si Stripe todavía lo procesa (`docs/pagos.md`) |
| `paid` | Firmado por los dos y pagado (lo marca el webhook). | — |
| `expired` | Venció sin completarse. | — |

Las transiciones, y quién hace cada una, están en `contractTransition`. Pasado su plazo, la página y la tarjeta lo muestran vencido aunque sweep todavía no lo haya marcado.

## El PDF

- **Cuándo se genera:** después del commit. Lo hace `after()` en la acción que aceptó, y sweep reintenta los que falten (`contract-pdfs`, de 5 en 5).
- **Qué datos usa:** los arma el servidor desde la cotización guardada (montos congelados), en el idioma del contrato. El bilingüe trae primero la versión en inglés y después la española.
- **Qué no incluye:** la dirección exacta (solo la zona; la dirección se comparte después del pago) ni la comisión ni el neto del Host.
- **Dónde se guarda:** en `contracts/<id>/v1.pdf`, con `upsert: false`; nunca se sobrescribe. Si un reintento encuentra el archivo ya subido, lo descarga y guarda el hash de ese archivo, sin volver a generarlo.
- **Qué guarda la fila:** `storage_path`, `sha256` y `pdf_generated_at`, los tres juntos.
- **Cuándo se firma:** nadie firma antes de que exista el PDF.

Al copiar texto del PDF, algunas ligaduras de Geist ("ff", "fi") pueden salir mal. El PDF se ve bien.

## Firmas

Cada firma (`contract_signatures`) guarda:

- la parte;
- el nombre escrito;
- la fecha;
- la IP y el navegador;
- la verificación de identidad (`identity_verifications`, verificada);
- el hash del PDF que firmó.

Es una firma electrónica simple (E-SIGN y UETA). El nombre debe tener al menos dos palabras (`signatureNameError`).

- **Host, a mano** (`signContractAsHost`): en `/contracts/<id>`, con su nombre completo, la casilla "Leí el contrato" y el botón coral "Firmar y aceptar". El servidor comprueba, con la fila bloqueada:
  - que es su turno;
  - que no pasaron sus 12 h;
  - que el PDF existe;
  - que su identidad está verificada (si no, la página enlaza a Verificación).

  Después, el contrato espera al Cliente, que recibe el aviso `contract-signed-host` con email.
- **Host, por adelantado** (Reserva Inmediata): al activarla en la publicación, el Host acepta la plantilla vigente con su nombre completo (`instant_book_consents`, una vez por versión). Sin eso, el servidor no guarda la publicación con Reserva Inmediata (`instantConsentRequired`).

  En cada contrato de Reserva Inmediata, la firma se registra sola al generarse el PDF (método `instant_consent`, con el nombre, la IP y el navegador del consentimiento). Hace falta también una verificación de identidad; sin ella, o sin consentimiento para la versión vigente, el Host firma a mano en sus 12 h.

  Si cambia `CONTRACT_TEMPLATE_VERSION`, el formulario le pide aceptar la nueva.
- **Cliente:** firma y paga en un solo paso, con su nombre completo, la casilla y su identidad verificada. El formulario solo aparece si el Host ya puede recibir transferencias; si no, el Cliente ve que debe esperar y el Host, un aviso para configurar sus pagos. Detalle en `docs/pagos.md`.

## Vencimiento

`expireContracts` (sweep, `expire-contracts`) toma en lotes, con `FOR UPDATE SKIP LOCKED`:

- los `awaiting_host` pasados de `host_sign_due_at`;
- los `awaiting_host` y `awaiting_client` pasados de `expires_at`.

Los `awaiting_payment` no: los vence `settleDuePayments` después de preguntar a Stripe (`docs/pagos.md`).

Para cada uno:

1. marca el contrato vencido;
2. borra el bloqueo del calendario (las horas quedan libres);
3. pasa la cotización a Vencida;
4. avisa a los dos con email (`contract-expired` al Cliente y `contract-expired-host` al Host), diciendo quién faltó.

Para reservar de nuevo hace falta otra cotización, o reservar otra vez al instante.

## Avisos

| Evento | A quién | Email |
| --- | --- | --- |
| Cotización o contraoferta aceptada (`quote-accepted`, `counter-accepted`) | Host / Cliente | Sí: el Host debe firmar en 12 h |
| Reserva Inmediata (`instant-booking`) | Host | Sí: dice si su firma quedó o si debe firmar |
| El Host firmó (`contract-signed-host`) | Cliente | Sí: su turno de firmar y pagar |
| Reserva pagada (`contract-paid`, `contract-paid-host`) | Los dos | Sí |
| Horario tomado (`booking-request-slot-taken`) | Clientes con solicitudes superpuestas | Sí |
| Contrato vencido (`contract-expired`, `contract-expired-host`) | Los dos | Sí |

Cada cambio de estado o del PDF se transmite por Realtime en el canal privado de la conversación (evento `contract`, con `{ id, quoteId, status }`). El chat y la página del contrato se recargan al recibirlo.

## Seguridad

- Solo el servidor escribe contratos, firmas y consentimientos. El navegador no tiene grants de escritura.
- Las dos partes leen su contrato, sin estas columnas:
  - la ruta del PDF;
  - el bloqueo;
  - el margen;
  - el consentimiento.
- Nadie lee `contract_signatures` desde el navegador.
- El PDF solo sale por `/api/contracts/<id>`, que comprueba la sesión y la parte, y responde con una URL firmada de 2 minutos (`Cache-Control: private, no-store`).
- Sin `ON DELETE CASCADE` desde usuarios: contratos y firmas se guardan 7 años. Ninguna limpieza borra objetos del bucket `contracts`.
- Tests:
  - `lib/domain/contracts.test.ts`: estados, plazos, idioma, nombre y plantilla (mismas claves en los dos idiomas, sin "escrow" ni "empleado").
  - `lib/server/contracts/render.test.ts`: el PDF y su hash.
  - `tests/rls/contracts.rls.test.ts`, contra dev:
    - la creación y el bloqueo;
    - el `notFree`;
    - las solicitudes vencidas por horario tomado;
    - la contraoferta;
    - la firma del Host y sus errores;
    - el vencimiento;
    - Reserva Inmediata con PDF real, hash y firma anticipada;
    - la vuelta a solicitud normal;
    - el consentimiento en la publicación;
    - lo que lee el navegador y el evento de Realtime.
