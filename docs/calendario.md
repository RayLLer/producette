# Calendario por horas

N4 en dos partes: (1) horario semanal, tiempo entre reservas, cálculo de disponibilidad y la garantía de que dos reservas nunca se superponen; (2) calendario unificado del Host, con bloqueos tocando las horas. Este documento cubre las dos partes.

| Pieza | Dónde |
| --- | --- |
| Reglas: horario semanal, ventanas abiertas, horas libres, si un tramo se puede reservar, margen | `lib/domain/availability.ts` |
| Hora de Miami (cambios de horario incluidos) | `lib/domain/time-zone.ts` (también lo usan los plazos) |
| Leer y guardar el horario, disponibilidad, bloquear una reserva | `lib/server/calendar.ts` |
| Tablas | `listing_weekly_hours`, `listing_calendar_blocks` y `listings.buffer_minutes` |
| Editor del horario en el formulario | `app/[locale]/(app)/host/listings/[id]/schedule-editor.tsx` |

## Reglas

Decisiones del 13 de diciembre (alcance, sección 5):

- **Hora de Miami** (`America/New_York`) y **tramos de 30 minutos** en todo: horario semanal, bloqueos y reservas.
- **Horario semanal por publicación**: cada día tiene uno o varios tramos o está "Cerrado".
  - Un tramo puede **cruzar la medianoche**: viernes de 18:00 a 02:00 del sábado.
  - Los tramos no se pisan, tampoco al pasar la medianoche ni del domingo al lunes.
  - Sin horario semanal no se puede enviar a revisión ("Horario semanal" en "Lo que falta").
- **Tiempo entre reservas** (`buffer_minutes`): lo elige el Host en cada publicación, de 0 a 8 horas de 30 en 30. Por defecto es 1 hora en locaciones y 0 en servicios.
  - Una reserva bloquea sus horas **más** ese margen después.
  - El margen se copia a cada reserva al bloquearla, así que cambiarlo no mueve las reservas ya hechas.
- **Horario y margen se aplican al momento**, también en una publicación publicada: son detalles operativos y no pasan por revisión.

## Cambios de horario (horario de verano)

Las horas del horario semanal son horas de reloj en Miami, y la conversión a instantes reales (`wallClockToInstant`) respeta los dos cambios del año:

- **Primavera** (segundo domingo de marzo, el reloj salta de 02:00 a 03:00): un tramo de 00:00 a 04:00 ese domingo dura **3 horas reales**. Una hora que no existe (02:30) cae justo después del salto.
- **Otoño** (primer domingo de noviembre, la 01:00 se repite): el mismo tramo dura **5 horas reales**. Una hora repetida se toma la primera vez.

Los tests (`lib/domain/availability.test.ts` y `time-zone.test.ts`) cubren los dos días con fechas reales: 14 de marzo de 2027 y 1 de noviembre de 2026.

## Bloqueos y reservas (`listing_calendar_blocks`)

- `manual`: horas que bloquea el Host (parte 2).
- `booking`: una reserva, que se bloquea **al generarse el contrato** (N8) con `blockBooking`.
  - `blocked_until` es el fin más el margen.
  - Antes de insertar, el servidor comprueba que la reserva cae dentro del horario y que ni ella ni su margen pisan otro bloqueo.
- **Nunca dos reservas superpuestas de la misma publicación**, margen incluido. Lo garantiza la base de datos con una restricción de exclusión (`btree_gist` sobre `tstzrange`): si dos contratos llegan al mismo instante, el segundo falla con `23P01`. Lo prueba un test de concurrencia en `tests/rls/calendar.rls.test.ts`, que manda dos inserciones a la vez por conexiones distintas.

## Quién lee qué

| | Horario semanal | Bloqueos |
| --- | --- | --- |
| Su Host | Sí | Sí |
| Público y otros usuarios | Solo de publicaciones publicadas | No: ven la disponibilidad que calcula el servidor |

Nadie escribe estas tablas desde el navegador.

## Calendario del Host (parte 2)

| Pieza | Dónde |
| --- | --- |
| Reglas: medias horas de un día, estado de cada media hora, bloquear y liberar, el mes | `lib/domain/calendar-view.ts` |
| Leer el calendario del Host y tocar una media hora | `lib/server/host-calendar.ts` |
| Página | `/<idioma>/host/calendar` (menú de Modo Host → Calendario) |

Sigue el prototipo ("Calendario"):

- **Arriba, una ficha por publicación**, cada una con su color, más "Todas". Las fichas llevan el nombre, así que el color nunca va solo, y no se usa verde (el manual lo reserva para Pago Protegido y Verificado).
- **Mes**: cada día marca con un punto de color las publicaciones que tienen reservas y con un punto rayado las horas bloqueadas. Tocar un día lo abre abajo.
- **Día por medias horas**, una columna por publicación:
  - **Reservado**: color lleno, con el margen después incluido.
  - **Bloqueado**: rayado.
  - **Libre**: borde.
  - **Cerrado**: gris, fuera del horario semanal.

  El día tiene sus medias horas reales: 46 el domingo de primavera y 50 el de otoño (la 01:00 y la 01:30 se repiten).
- **Bloquear tocando**: con **una** publicación elegida, tocar una media hora libre la bloquea y tocar una bloqueada la libera.
  - Las medias horas bloqueadas vecinas se juntan en un solo bloqueo; liberar una del medio lo parte en dos.
  - No se pueden tocar las horas reservadas ni su margen, las cerradas ni las que ya pasaron.
  - Con "Todas" solo se mira.
- **En el teléfono** la tabla se desplaza dentro de su caja; la página nunca se desplaza de lado.
- **Seguridad**: cada toque es una acción del servidor que comprueba que la publicación es del Host, en una transacción con la fila de la publicación bloqueada.
