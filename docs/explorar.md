# Explorar, ficha pública y perfil del Host

La N5 en partes: (1) ranking, el orden por defecto; (2a) la ficha pública; (2b) Explorar con filtros y mapa y las páginas por categoría; (3) perfil público del Host, landing, testimonios y el reporte "no coincide con las fotos". Este documento cubre por ahora las partes 1 y 2a.

| Pieza | Dónde |
| --- | --- |
| Reglas del ranking: pesos, promedio ajustado, listing completo, bono | `lib/domain/ranking.ts` |
| Calcular y guardar, proceso nocturno `rank-listings` | `lib/server/ranking.ts` |
| Tabla | `listing_rankings` (interna: sin grants al navegador) |
| Ficha: idioma de los textos, horas libres por día | `lib/domain/public-listing.ts` |
| Datos públicos de una publicación, mes de disponibilidad, sitemap | `lib/server/public-listings.ts` |
| Página | `app/[locale]/(public)/listings/[id]/page.tsx` (`/es/listings/<id>`, `/en/listings/<id>`) |

## Ranking

Puntaje de negativo a 100 por publicación (alcance 79–88). Lo recalcula cada noche el proceso `rank-listings` y es el orden por defecto de Explorar y de las páginas por categoría; cuando se ordena por precio o por calificación, el ranking desempata.

| Componente | Puntos | De quién |
| --- | --- | --- |
| Calificación: 40 × (promedio ajustado / 5) | 0 a 40 | Host |
| Respuesta en 24 h: 20 × tasa | 0 a 20 | Host |
| Reservas completadas en 12 meses: 20 × (reservas / 10, máximo 1) | 0 a 20 | Host |
| Listing completo: 2 por cada extra | 0 a 10 | Publicación |
| Bono de los primeros 30 días desde la primera aprobación | 10 | Publicación |
| Cada cancelación del Host en 6 meses | −15 | Host |
| Cada No se presentó del Host en 6 meses | −20 | Host |

Decisiones del 14 de diciembre (alcance, sección 5):

- **Por publicación**: lo del Host lo comparten todas sus publicaciones; "completo" y el bono son de cada una.
- **Promedio ajustado bayesiano**, con m = 5: (suma de estrellas + 5 × promedio de la plataforma) / (número de reviews + 5). Así una sola review de 5 estrellas no le gana a veinte de 4.8. Mientras la plataforma no tenga reviews, el promedio base es 4.5: todo Host sin reviews suma 36.
- **Listing completo**, 2 puntos por cada extra más allá del mínimo para publicar: 8 fotos aprobadas o más, título y descripción en los dos idiomas, reglas, al menos 3 incluidos o equipo del catálogo y precio por día.
- El puntaje se redondea a la centésima. Empates: la publicada más recientemente primero, luego por id.
- Los pesos son un punto de partida: se ajustan en `RANKING_WEIGHTS`.

### Lo que todavía vale 0

Las etapas que traen cada dato llenan su parte en `hostInputs` y `platformMean` (`lib/server/ranking.ts`):

| Dato | Etapa |
| --- | --- |
| Reviews y promedio de la plataforma | N11 |
| Tasa de respuesta en 24 h (sin solicitudes cuenta 0; pregunta abierta de la N6) | N6 |
| Reservas completadas, No se presentó | N10 |
| Cancelaciones del Host | N9 |

Hoy el puntaje va de 36 a 56: calificación base, listing completo y bono.

### Cuándo se calcula

- **Cada noche** (`producette-nightly`, 08:00 UTC): todas las publicaciones publicadas cuyo ranking es anterior a esa ejecución, en lotes de 500 y hasta 20 lotes; lo que no alcance queda para la noche siguiente. Repetirlo o correr dos a la vez solo reescribe los mismos valores.
- **Al aprobar una publicación nueva**, en la misma transacción, para que el bono se vea desde el primer día.
- Una publicación pausada conserva su fila y se recalcula la noche en que vuelva a estar publicada.
- En dev: `node scripts/sweep.mjs --path /api/internal/nightly` con `npm run dev` corriendo.

### Privacidad

El desglose deja ver cancelaciones y No se presentó del Host. Por eso `listing_rankings` no tiene grants para el navegador: Explorar ordena en el servidor y solo muestra el resultado. La fila se borra con su publicación (cascade desde `listings`, nunca desde usuarios); es un dato derivado.

## Ficha

Página pública de una publicación, sin sesión: `/es/listings/<id>` y `/en/listings/<id>`.

- **Quién se ve**: publicada, de un Host con identidad verificada y cuenta sin anonimizar (`publicListingCondition`, que también usarán Explorar y las categorías). Borradores, publicaciones en revisión, pausadas o rechazadas devuelven 404.
- **Qué nunca sale**: la dirección exacta y sus coordenadas, los ids de cuenta, las fotos sin aprobar. El mapa usa el centro del área aproximada guardado con la publicación y solo carga Mapbox cuando el visitante toca "Ver el área en el mapa" (cada carga cuenta en la cuota mensual).
- **Idioma**: los textos van en el idioma del visitante si el Host escribió título y descripción en ese idioma; si no, en el original, con el aviso "Solo disponible en español" o "Only available in English". Nunca se traducen. Los nombres del catálogo (tipo, zonas, incluidos, equipo) sí van en el idioma del visitante.
- **Tarifas**: por hora con mínimo, por día, hora extra y limpieza, con montos en formato de EE. UU. (`lib/format.ts`). Debajo, "Al precio se suma 5% de Pago Protegido", con la tasa vigente de `fee_settings`. La ficha no calcula totales: cómo se combinan horas, limpieza y comisión lo resuelve la cotización (N7).
- **Disponibilidad**: un mes con los días que tienen horas libres y, para el día elegido (`?date=`), los tramos donde cabe una reserva del mínimo de horas (o de 30 minutos si no hay mínimo), desde la siguiente media hora. Las horas libres son el horario semanal menos los bloqueos manuales y las reservas con su margen; el público no distingue unos de otros. Un tramo que cruza la medianoche cuenta para los dos días. El calendario va desde hoy hasta un año (es solo un límite de navegación). Sin horario semanal, la ficha lo dice y no aparece en Explorar.
- **Pedir una cotización** llega con las solicitudes (N6). Hoy la ficha muestra la disponibilidad y el bloque de Pago Protegido.
- **SEO**: título y descripción de la publicación, canonical y `hreflang` (`alternatesFor`), imagen Open Graph de la portada. El `sitemap` (solo en producción, se regenera cada hora) incluye las fichas públicas con horario.
- **Host**: en su publicación publicada ve "Ver la ficha pública" y, si se quedó sin horario semanal, el aviso de que no aparece en Explorar.
