# Producette · Plan de desarrollo de negocio, Fase 1

28 de noviembre de 2026 · sigue a `docs/plan-entornos.md`, cuya construcción (Pasos 0 a 8) quedó cerrada ese día.

Este plan ordena en etapas las funciones de `docs/alcance-fase-1.md`: el recorrido de una reserva, desde que un Host publica hasta que Cliente y Host se califican, y el panel de administración. No agrega reglas de negocio. Cuando el alcance no define algo, la etapa lo deja como **pregunta abierta** y Claude Code la hace antes de construir.

## Cómo usar este plan

- **Una etapa se divide en tareas.** Cada tarea es una rama `feat/*` con su PR, como en la construcción. Las tareas sugeridas de cada etapa son un punto de partida; Claude Code puede proponer otro corte en el primer mensaje de la etapa.
- **Al empezar una etapa**, Claude Code:
  1. lee la etapa y las líneas del alcance que cita;
  2. hace las preguntas abiertas que siguen sin respuesta;
  3. propone el corte en tareas.
- **Las decisiones nuevas** se anotan en la sección 5 del alcance (el documento las pide así) y en la memoria del proyecto.
- **Una sola rama con migraciones a la vez**, porque dev es una base compartida.
- **Cada etapa termina** cuando se cumplen sus criterios de **Hecho cuando**, comprobados en local contra dev y la sandbox de Stripe.
- **Costo**: sigue en $0 al mes. Las verificaciones de Stripe Identity en la sandbox no se cobran. La web pública llega con el Paso 9 del plan de entornos, que se puede hacer en cualquier momento de este plan, cuando haga falta una URL pública.

### Lo que ya está hecho y se reutiliza

| Pieza | Dónde |
| --- | --- |
| Comisiones (5% sin tope, 10%, 8% fundador, 3% enlace) y monto menor acordado | `lib/domain/fees.ts` |
| Plazos y días hábiles | `lib/domain/deadlines.ts`, `lib/domain/business-calendar.ts`, `docs/plazos.md` |
| Procesos de vencimiento (`sweep`, `nightly`) y `job_runs` | `lib/server/jobs/` |
| Cliente de Stripe al registrarse; webhooks con repartidor único | `lib/server/stripe/` |
| Estado de la cuenta de cobro del Host (`stripe_transfers`) | tabla `host_stripe_accounts` |
| Emails: envío único, cola `email_outbox`, plantillas bilingües | `lib/server/email.ts`, `emails/`, `docs/emails.md` |
| Onboarding, Términos, Privacidad y mayor de 18 | `lib/server/onboarding.ts`, `docs/onboarding.md` |
| Mapa con área aproximada | `components/map/`, `docs/mapa.md` |
| Panel: roles, `requireRole()`, `audit_log` | `lib/server/auth.ts` |

## Orden de las etapas

```
N1 Estructura y cuenta ─┬─ N2 Identidad y cobros ── N3 Publicaciones ── N4 Calendario ── N5 Explorar
                        │                                                                   │
                        └──────────── N6 Solicitudes y chat ◄────────────────────────────────┘
                                          │
                     N7 Cotizaciones ── N8 Contrato y pago ── N9 Liberación y Wallet
                                                                   │
                                              N10 Cancelaciones y disputas ── N11 Reviews
N12 Panel de administración: sus pantallas se construyen dentro de cada etapa y se completan al final.
N13 Cierre antes del lanzamiento.
```

---

## N1 · Estructura de la web y cuenta

Base común a todas las pantallas: navegación, idioma, Modo Cliente o Modo Host y notificaciones. Alcance: líneas 51, 57, 61, 176-178, 410 y 415.

**Tareas sugeridas**
- **Páginas de cuenta en `/es` y `/en`**: mover login, registro, recuperación y confirmación desde `/auth` (hoy en inglés, de la plantilla) a rutas con idioma, con textos en `messages`. Las rutas de servidor (`/auth/confirm`, `/auth/callback`, `/auth/continue`) se quedan donde están.
- **Barra superior**: logo, selector de idioma (que conserva la ruta), sesión y **selector Modo Cliente / Modo Host**. El modo activo se guarda en el servidor, no en el navegador (`CLAUDE.md`). Las páginas comunes, como Ayuda, no lo cambian.
- **Menú de cuenta según el modo** (alcance 415). Cada entrada aparece cuando existe su pantalla.
- **"Mi perfil" de Cliente**: nombre, presentación e idioma preferido. El idioma también se cambia desde aquí (alcance 51).
- **Centro de notificaciones**: tabla `notifications`, campana con contador y página de notificaciones; los emails salen por `sendEmail` o por `email_outbox`. Cada etapa agrega sus avisos.
- `requireOnboardedUser()` en todas las páginas con sesión.

**Preguntas abiertas**
- ¿Qué notificaciones van también por email y cuáles solo en la web? Se decide etapa por etapa; los emails críticos (contrato, pago, liberación, reembolso, disputa) van siempre por email.

**Hecho cuando**: login, registro y recuperación funcionan en `/es` y `/en`; el selector de idioma conserva la página; el modo elegido se mantiene al entrar desde otro navegador; el menú cambia según el modo; una notificación de prueba aparece en la campana y llega por email.

## N2 · Identidad verificada y cuentas de cobro

KYC una sola vez por persona, el Modo Host con su cuenta de cobro y el enlace propio del Host. Alcance: líneas 15, 58-62, 244-248 y 255-257.

**Antes de empezar [Persona]**: Stripe Identity activado en la sandbox dev (ya hecho) y perfil de plataforma de Connect (ya hecho).

**Tareas sugeridas**
- **Stripe Identity** (skill `producette-stripe`, `references/identity.md`):
  - sesión de verificación;
  - manejadores de `identity.verification_session.*` en el repartidor;
  - estado de KYC en la cuenta;
  - `requireVerified()` antes de pagar, cobrar, publicar o enviar una cotización (alcance 247);
  - insignia "Verificado" en los perfiles.
- **Activar Modo Host**:
  - crea el perfil Host;
  - crea la cuenta Accounts v2 (`recipient`, panel Express) con su enlace de onboarding;
  - crea la fila en `host_stripe_accounts`, que los webhooks v2 del Paso 5 mantienen al día;
  - deja entrar al panel Express desde la cuenta.
- **Enlace propio del Host**:
  - un enlace por Host;
  - una persona que se registra desde él queda con `referred_by_host_id` de ese Host;
  - solo aplica a cuentas nuevas: si la persona ya existía, no aplica (alcance 62).

**Preguntas abiertas**
- ¿Cuánto tiempo vale el enlace propio entre el clic y el registro? Por ejemplo, 30 días en una cookie.
- ¿Qué pide Identity: documento solamente, o documento y selfie?

**Hecho cuando**:
- una verificación de prueba en la sandbox deja la cuenta como verificada por webhook, y una rechazada pide reintentar;
- un Host completa el onboarding de Connect en la sandbox y `transfers_status` pasa a `active`;
- una cuenta nueva registrada desde un enlace queda asociada a ese Host, y una que ya existía, no;
- cobrar, publicar o cotizar sin KYC se rechaza en el servidor.

## N3 · Publicaciones (listings)

El Host publica locaciones y servicios, y el admin los revisa antes de publicarlos. Alcance: líneas 48-49, 64-74, 185, 257 y 322.

**Tareas sugeridas**
- **Tablas**:
  - publicaciones (locación o servicio), con estados borrador, en revisión, publicada, pausada y rechazada;
  - precios: por hora con mínimo de horas, por día opcional, hora extra y limpieza;
  - campos fijos: capacidad, reglas, equipo, estacionamiento y acceso de carga;
  - textos bilingües: idioma principal obligatorio y el otro opcional;
  - Reserva Inmediata opcional;
  - permisos de rodaje y exigencia de COI;
  - declaración de propiedad o autorización, con un documento opcional en un bucket privado.
- **Ubicación**:
  - la dirección y las coordenadas exactas van en una tabla aparte, legible solo después del pago;
  - el centro aproximado se calcula una vez con `approximateAreaCenter` (`docs/mapa.md`).
- **Fotos**: subida directa a `photo-uploads`, procesado con sharp (sin EXIF ni GPS, tres anchos) y publicación en `listing-photos` (skill `producette-archivos`).
- **"Mis publicaciones"** en Modo Host, con pestañas Locaciones y Servicios (alcance 414).
- **Revisión del admin**: primera pantalla del panel `/admin`, con la cola de revisión, aprobar o rechazar con motivo y `audit_log`.
- **Fundadores**: los primeros 100 Hosts en publicar quedan con `founder_number` y 8% de por vida (alcance 257).
- Publicar exige KYC y la cuenta de cobro creada.

**Preguntas abiertas**
- Lista de **tipos de locación** (rooftop, estudio, casa…) y de **tipos de servicio**.
- Lista de **servicios incluidos** y de **equipo**: ¿opciones fijas o texto libre?
- ¿Cuántas **fotos mínimas** necesita una publicación? También cuenta para el ranking (alcance 83).
- ¿Los **servicios** se cobran por hora como las locaciones, o por otro esquema?
- ¿El número de fundador se asigna al **enviar** a revisión o al **aprobarse** la primera publicación?

**Hecho cuando**:
- un Host verificado crea una publicación con fotos y las fotos guardadas no tienen EXIF;
- la envía, el admin la aprueba con motivo en la bitácora y aparece publicada;
- un test de RLS demuestra que la dirección exacta no la lee nadie más que su Host;
- la primera publicación aprobada recibe número de fundador.

## N4 · Calendario por horas

Disponibilidad por horas y por publicación, sin doble reserva. Alcance: líneas 90 y 413; `CLAUDE.md` → Calendario.

**Tareas sugeridas**
- Horario semanal por publicación, bloqueos manuales del Host y **calendario unificado** en el panel del Host, con un color por publicación.
- Cálculo de disponibilidad como función pura (`lib/domain`), en hora de Miami y con cambio de horario cubierto por tests.
- Restricción de exclusión (`btree_gist` sobre `tstzrange`) para que dos reservas confirmadas nunca se superpongan.

**Preguntas abiertas**
- ¿Hace falta un tiempo libre entre una reserva y la siguiente, por ejemplo para limpieza?

**Hecho cuando**: el Host bloquea horas tocándolas; una hora bloqueada o con contrato no aparece disponible; un test de concurrencia demuestra que dos contratos superpuestos no pueden existir; los cálculos aciertan en los días de cambio de horario.

## N5 · Explorar, ficha pública y perfil del Host

Búsqueda sin cuenta, páginas indexables y ranking. Alcance: líneas 29, 46-49, 73, 78-91, 411-412 y 416.

**Tareas sugeridas**
- **Explorar**:
  - filtros por tipo, precio, capacidad, zona y fecha, con lista o mapa de áreas aproximadas;
  - solo aparecen Hosts verificados;
  - orden por defecto: el ranking; ordenar por precio o por calificación desempata con él (alcance 412).
- **Ranking nocturno**:
  - función pura con los pesos del alcance (líneas 79-88), con tests;
  - proceso en `nightly` que lo guarda.
  - Los componentes que dependen de etapas posteriores (reviews, reservas, cancelaciones) valen 0 hasta que existan.
- **Ficha** de locación y de servicio. Si falta un idioma, se muestra la etiqueta "Solo disponible en español" o "Only available in English".
- **Páginas por categoría** (por ejemplo, `/miami/rooftops`): son Explorar con un filtro y un texto propio. Llevan metadatos, `hreflang` y entran en el `sitemap`.
- **Perfil público del Host** (alcance 416).
- **Landing** con catálogo y testimonios fijos.
- **Reporte "no coincide con las fotos"**, que llega a una cola del panel.

**Preguntas abiertas**
- ¿Qué **zonas** de Miami se ofrecen en el filtro, y con qué límites?
- **Testimonios**: ¿quiénes son y qué textos llevan?
- ¿Qué **categorías** tienen página propia para Google, y con qué textos?

**Hecho cuando**:
- un visitante sin cuenta filtra y ve resultados en lista y en mapa, y el mapa nunca muestra la dirección exacta;
- las páginas por categoría tienen canonical y `hreflang` y entran en el `sitemap`;
- el ranking se recalcula en `nightly`, y sus tests cubren los pesos y el promedio ajustado;
- un reporte llega al panel.

## N6 · Solicitudes, chat y avisos

Primer contacto entre Cliente y Host. Alcance: líneas 31, 89, 93-106 y 119.

**Tareas sugeridas**
- **Solicitud** con fecha, horario, número de personas y tipo de producción. Vence a las 24 h sin respuesta (`deadlines.ts`, más un proceso en `sweep`). Exige cuenta con email verificado.
- **Chat**:
  - los mensajes se insertan **solo** desde una acción del servidor que aplica el filtro;
  - lectura en tiempo real por broadcast en canales privados (`CLAUDE.md`).
- **Filtro antes del contrato** (alcance 96-102), como función pura con tests:
  - bloquea teléfonos, emails, @usuarios y las palabras whatsapp, instagram y telegram;
  - "$1,500" y "1500" deben pasar;
  - cada bloqueo queda registrado;
  - con más de 3 bloqueos en una conversación, avisa al admin.
- **Límite** de 20 mensajes por conversación, con aviso en el 18. El contador se reinicia al enviar una cotización. El botón de cotización está siempre visible y hay banners sobre la protección que se pierde fuera de la plataforma.
- **Después del contrato y el pago**: chat libre, con archivos, en un bucket privado con URLs firmadas. Después de un primer trabajo, el chat entre esas dos personas queda libre para siempre.
- El Host ve el perfil del Cliente al recibir la solicitud.

**Preguntas abiertas**
- ¿La conversación es **por pareja** Cliente-Host, o **por publicación**? El alcance dice que el chat queda libre "entre ellos" después de un trabajo, lo que sugiere por pareja.
- Lista de **tipos de producción** de la solicitud.
- **Ranking, respuesta en 24 h sin solicitudes** (anotado el 14 de diciembre): hoy un Host sin solicitudes saca 0 en ese componente (20 puntos), igual que uno que nunca responde; el bono de 30 días lo compensa al principio. Decidir si un Host sin solicitudes recibe 0, la tasa media de la plataforma o un valor neutro (como el promedio bayesiano de las reviews). Se aplica en `hostInputs` de `lib/server/ranking.ts`.

**Hecho cuando**:
- los tests del filtro cubren los casos del alcance;
- el mensaje 21 se rechaza y el aviso aparece en el 18;
- un mensaje llega al otro lado sin recargar la página;
- una solicitud sin respuesta vence a las 24 h (probado con `DEADLINE_SCALE`);
- los tests de RLS impiden leer conversaciones ajenas.

## N7 · Cotizaciones

Cotización formal como tarjeta en el chat y en "Mis cotizaciones". Alcance: líneas 32-35, 108-126.

**Tareas sugeridas**
- **Máquina de estados** como función pura con tests: Borrador, Enviada, Vista, Contra-oferta, Aceptada, Rechazada, Retirada, Vencida y Convertida.
- **Versiones**: una cotización enviada no se edita; una contraoferta o un cambio crean una versión nueva enlazada a la anterior.
- **Montos**: con `calculateFees` y las tasas de `fee_settings`, **guardadas en la cotización**. El Cliente ve precio + 5%; el Host ve total, comisión y neto.
- **Vencimientos**: validez con `quoteValidUntil` (7 días y nunca después de 24 h antes del inicio) y contraoferta a las 24 h, en `sweep`.
- **Tarjeta en el chat y "Mis cotizaciones"** sobre el mismo registro, que se actualizan solas. Cláusula adicional opcional y favoritas.
- **Cotización automática** (Aceptada por defecto) cuando el Cliente acepta el precio de catálogo o usa Reserva Inmediata, posible entre 10 días y 3 meses antes.
- Enviar una cotización exige KYC y que la cuenta de cobro del Host esté **habilitada** (`stripe_transfers` activo) en ese momento (alcance, 13 de diciembre). Si no lo está, se bloquea y se le pide completar sus datos en Stripe.

**Hecho cuando**:
- los tests de la máquina de estados y de los montos pasan, con los ejemplos del alcance;
- aceptar desde el chat se ve como Aceptada en el panel, y al revés;
- una contraoferta crea una versión nueva enlazada;
- las cotizaciones vencen en su fecha;
- Reserva Inmediata solo se ofrece entre 10 días y 3 meses antes.

## N8 · Contrato, verificación del Cliente y Pago Protegido

De la cotización aceptada al pago. Alcance: líneas 7-10 (recorrido), 128-140, 214, 302-307 y 322.

**Antes de empezar [Persona]**: plantilla base del contrato en ambos idiomas. Mientras el abogado la revisa, se usa una provisional, como con los Términos.

**Tareas sugeridas**
- **Contrato**:
  - se genera desde la cotización aceptada (`@react-pdf/renderer`, skill `producette-archivos`);
  - lleva el encabezado de facilitador, las cláusulas adicionales y los permisos de rodaje a cargo del Cliente;
  - sale en el idioma de ambas partes, o bilingüe con la cláusula de versión que prevalece;
  - se guarda inmutable, con su hash SHA-256, en un bucket privado.
- **Calendario**: el horario se bloquea al **generarse** el contrato y las solicitudes superpuestas vencen; si el contrato vence sin pago (24 h), el horario se libera (alcance 90).
- **Firma** "Firmar y aceptar": registra nombre, fecha y hora, IP, ID verificado con KYC y hash del PDF.
- **Pago**:
  - KYC del Cliente, una sola vez, y tarjeta con Payment Element;
  - antes de crear el PaymentIntent, la cuenta de cobro del Host tiene que estar habilitada (`stripe_transfers` activo); si no, no se cobra (alcance, 13 de diciembre);
  - PaymentIntent por precio + 5% con `transfer_group` y clave de idempotencia;
  - el webhook `payment_intent.succeeded` marca el pago.
  - Nunca se decide un monto en el navegador.
- **Después del pago**: se habilitan la dirección exacta y el chat libre; los emails de contrato y de pago salen por `email_outbox`.

**Preguntas abiertas**
- **Versión que prevalece** en los contratos bilingües. El alcance recomienda inglés; falta confirmarlo (línea 333).
- **Orden de firma**: ¿firma primero el Host o el Cliente? ¿El pago va justo después de la firma del Cliente?
- **Reservas de varios días**: ¿un solo contrato y un solo cargo? El alcance dice una sola liberación al final (línea 146).

**Hecho cuando**, en la sandbox:
- cotización aceptada → contrato → dos firmas → pago con tarjeta de prueba → el webhook marca el pago → el Cliente ve la dirección exacta;
- un contrato sin pagar vence y libera el horario;
- el PDF guardado coincide con su hash;
- reenviar el webhook no duplica nada.

## N9 · Trabajo completado, liberación y Wallet

Alcance: líneas 11-13, 138-146, 157-162, 239 y 271-283.

**Tareas sugeridas**
- **"Trabajo completado"** del Host: indica si hubo daños o si el monto cambió a menos o a más, y abre la ventana de 48 h (`deadlines.ts`).
- **"Confirmar y liberar"** del Cliente: registra fecha, hora, IP y usuario como evidencia.
- **Liberación automática** en `sweep` al vencer la ventana. La transferencia lleva `source_transaction` y exige `stripe_transfers` activo.
- **Monto menor**: reembolso de la diferencia y liberación con `settleLowerAgreedPrice`, sin recalcular comisiones (decisión del 25/11).
- **Monto mayor**: el Cliente lo confirma y autoriza.
  - Si lo confirma antes de la liberación, se libera todo junto y se recalculan el 5% y el 10%.
  - Si lo confirma después, se hace un cargo nuevo con sus comisiones.
  - Si no lo confirma, el Host abre una disputa (alcance 279-283).
- **Wallet**, calculado desde Stripe, sin saldo propio:
  - Host: Retenido, En camino a tu banco y Pagado;
  - Cliente: pagos, reembolsos y recibos, que muestran "Pago Protegido: 5%" y "Comisión de plataforma: 10%".

**Preguntas abiertas**
- **Monto mayor confirmado antes de la liberación**: el pago adicional, ¿es un segundo cargo a la tarjeta guardada en ese momento?

**Hecho cuando**, en la sandbox:
- confirmar libera y transfiere el neto de la cotización;
- sin confirmar, se libera solo al vencer la ventana (probado con `DEADLINE_SCALE`);
- un monto menor reembolsa la diferencia y transfiere lo que corresponde;
- un monto mayor confirmado después de la liberación genera un cargo nuevo;
- el Wallet de cada parte coincide con Stripe.

## N10 · Cancelaciones, No se presentó y disputas

Alcance: líneas 148-155, 183, 186-188, 242 y 285-300.

**Tareas sugeridas**
- **Tabla de cancelaciones del Cliente** (alcance 289-295) como función pura con tests, incluida la comisión sobre la penalización (alcance 298).
- **Cancelación del Host**: el Cliente recibe el 100% más el 5%.
  - El 5% queda como deuda del Host y se descuenta de su próxima liberación.
  - La cancelación queda marcada en el perfil y baja en el ranking.
  - Con 3 cancelaciones o No se presentó en 6 meses, la cuenta se suspende.
- **Fuerza mayor**: ambas partes la confirman y el admin la aprueba. Cambio de fecha sin costo, o reembolso del 100% del precio con el 5% retenido (alcance 151).
- **No se presentó**: el Host tiene 48 h para responder con evidencia.
  - Si no responde, reembolso automático del 100% y del 5%, más la deuda.
  - Si responde, pasa a disputa.
- **Reportar un problema** dentro de las 48 h congela los fondos y abre una disputa.
- **Disputa**:
  - ambas partes suben evidencia (bucket privado);
  - el admin decide en 5 días hábiles (`disputeDecisionDueAt`): 100% al proveedor, 100% al cliente o reparto parcial;
  - la decisión se ejecuta en Stripe (reembolso o reversión de la transferencia), con motivo y `audit_log`.
- **Contracargos bancarios** (`charge.dispute.*`): circuito aparte, con la evidencia del contrato, el chat y el clic de liberación.

**Preguntas abiertas**
- **"Cliente No se presenta"**: ¿quién lo declara, el Host al marcar el trabajo? ¿Con qué evidencia?
- **Reservas de varios días**: ¿cómo se cuenta el aviso de cancelación?
- **Suspensión**: ¿la aplica el sistema sola o la confirma el admin?

**Hecho cuando**:
- los tests de la tabla de cancelaciones cubren cada tramo con el ejemplo de $3,400;
- en la sandbox, cada camino (cancelación del Cliente, del Host, No se presentó y disputa con cada decisión) produce los reembolsos y transferencias correctos;
- cada acción del admin queda en `audit_log` con su motivo.

## N11 · Reviews

Alcance: líneas 19, 164-174 y 412 (promedio ajustado).

**Tareas sugeridas**
- **Activación** al liberarse los fondos y **ventana de 7 días**, con recordatorios los días 1, 5, 6 y 7 (procesos y emails).
- **Ciegas**: ninguna se muestra hasta que califican las dos partes o vence la ventana.
- **Contenido**: puntuación de 1 a 5, 4 categorías y texto opcional.
- **Una respuesta pública** de la parte calificada.
- **Permanentes**: solo el admin las elimina, con motivo.
- **Sin review** si la reserva se canceló. Con No se presentó, puede calificar quien quedó esperando.
- El **promedio ajustado** alimenta el ranking de N5.

**Preguntas abiertas**
- ¿Cuáles son las **4 categorías**? ¿Son las mismas para calificar a un Host y a un Cliente?
- ¿Con qué fórmula se calcula el **promedio ajustado**? Por ejemplo, un promedio bayesiano con un número mínimo de reviews.

**Hecho cuando**:
- las reviews permanecen ocultas hasta que califican ambas partes o vence la ventana;
- los recordatorios salen en sus días (probado con `DEADLINE_SCALE`);
- una reserva cancelada no deja calificar;
- el ranking usa el promedio ajustado.

## N12 · Panel de administración

En español y sin idioma en la URL. Alcance: líneas 180-202. Las pantallas que necesita cada etapa se construyen en ella:
- **N3**: revisión de publicaciones;
- **N5**: reportes de fotos;
- **N6**: mensajes bloqueados;
- **N10**: disputas y fuerza mayor.

Esta etapa completa el resto.

**Tareas sugeridas**
- **Dashboard**: reservas activas, GMV, comisiones y usuarios nuevos.
- **Usuarios**: ver, verificar y suspender, con historial de solicitudes, servicios prestados y deudas.
- **KYC**: verificaciones pendientes, aprobadas y rechazadas.
- **Transacciones**: forzar liberación o reembolso, con motivo y `audit_log`.
- **Reviews**: moderación.
- **Términos**: registro de aceptaciones (ya en `legal_acceptances`).
- **Comisiones**: nueva fila en `fee_settings`, solo Admin; afecta únicamente a cotizaciones nuevas.
- **Notificaciones del sistema** a usuarios.
- **Reportes exportables** de transacciones, usuarios e ingresos.
- **Usuarios del panel y roles**: Admin, Soporte y Finanzas, con lo que cada uno puede y no puede hacer (alcance 196-198), verificado en el servidor en cada acción.

**Hecho cuando**:
- Patricia, como Admin, opera cada pantalla;
- los tests demuestran que Soporte no mueve dinero ni cambia comisiones, y que Finanzas no edita usuarios, publicaciones ni contenido;
- toda acción sobre dinero o cuentas queda en la bitácora con motivo.

## N13 · Cierre antes del lanzamiento

- **Textos definitivos** de Términos, Privacidad y contrato base, revisados por el abogado en Florida (alcance 334): reemplazar las páginas provisionales, quitar el `noindex` y subir la versión. Todas las cuentas tendrán que aceptarlos de nuevo.
- **Borrado de cuenta a pedido**: la cuenta se anonimiza, y contratos y pagos se conservan 7 años (alcance 326).
- **Revisión del contador**: impuesto de ventas de Florida y umbral del 1099-K (alcance 335).
- **Pendientes del Paso 9**: pantalla de autorización de Google (dominio propio o verificación de marca), tokens de producción y variables de Vercel.
- **Admin de pruebas** (`admin1`, decisión del 1 de diciembre): el seed lo crea en dev y en staging con la contraseña conocida de los usuarios de prueba, para los e2e del panel y para las pruebas de la persona. En staging se queda. Al pasar a producción hay que asegurarse de que no exista allí: el seed se niega a correr contra producción, y antes del lanzamiento se revisa `panel_users` de producción para que solo estén cuentas reales y se elimina cualquier usuario de prueba.
- **Revisión de accesibilidad** (WCAG 2.2 AA) y prueba completa del recorrido en teléfono, tablet y escritorio, en staging.

## Preguntas abiertas, todas juntas

| Etapa | Pregunta |
| --- | --- |
| N1 | Qué notificaciones van también por email |
| N2 | Validez del enlace propio del Host; qué pide Stripe Identity |
| N3 | Tipos de locación y de servicio; servicios incluidos y equipo; fotos mínimas; cómo se cobran los servicios; cuándo se asigna el número de fundador |
| N4 | Tiempo libre entre reservas |
| N5 | Zonas del filtro; testimonios; categorías con página propia |
| N6 | Conversación por pareja o por publicación; tipos de producción; respuesta en 24 h del ranking cuando el Host no tiene solicitudes |
| N8 | Versión que prevalece en contratos bilingües; orden de firma; reservas de varios días |
| N9 | Cargo del monto mayor confirmado antes de la liberación |
| N10 | Quién declara que el Cliente no se presentó; aviso en reservas de varios días; suspensión automática o confirmada |
| N11 | Las 4 categorías de las reviews; fórmula del promedio ajustado |
