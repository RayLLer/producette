# Calendario por horas

N4 en dos partes: (1) horario semanal, tiempo entre reservas, cálculo de disponibilidad y la garantía de que dos reservas nunca se superponen; (2) calendario unificado del Host, con bloqueos tocando las horas. Este documento cubre la parte 1.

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
