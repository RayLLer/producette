# Explorar, ficha pública y perfil del Host

La N5 en partes: (1) ranking, el orden por defecto; (2a) la ficha pública; (2b) Explorar con filtros y mapa y las páginas por categoría; (3) perfil público del Host, landing, testimonios y el reporte "no coincide con las fotos". Este documento cubre las partes 1, 2a, 2b, 2c (categorías y mapa) y la parte 3: perfil público del Host, landing y reportes de fotos.

| Pieza | Dónde |
| --- | --- |
| Reglas del ranking: pesos, promedio ajustado, listing completo, bono | `lib/domain/ranking.ts` |
| Calcular y guardar, proceso nocturno `rank-listings` | `lib/server/ranking.ts` |
| Tabla | `listing_rankings` (interna: sin grants al navegador) |
| Ficha: idioma de los textos, horas libres por día | `lib/domain/public-listing.ts` |
| Datos públicos de una publicación, mes de disponibilidad, sitemap | `lib/server/public-listings.ts` |
| Ficha | `app/[locale]/(public)/listings/[listing]/page.tsx` (`/es/listings/<slug>-<id>`) |
| Explorar: filtros en la URL y orden | `lib/domain/explore.ts` |
| Búsqueda | `lib/server/explore.ts` |
| Página y vista (la reutilizan las categorías) | `app/[locale]/(public)/explore/page.tsx`, `components/explore/` |
| Páginas de categoría | `app/[locale]/(public)/miami/[category]/page.tsx`; URLs y textos en `listing_types` |
| Mapa de Explorar | `components/map/explore-map.tsx` (carga bajo demanda con `explore-map-lazy.tsx`) |
| Perfil público del Host | `app/[locale]/(public)/hosts/[profile]/page.tsx`, `lib/server/host-profile.ts` |
| Mi perfil de Host | `app/[locale]/(app)/host/profile/` |
| Landing: reglas (testimonios, categorías) | `lib/domain/landing.ts` |
| Landing: datos y página | `landingData` en `lib/server/explore.ts`, `app/[locale]/(public)/page.tsx`, `components/landing/` |
| Reportes de fotos: reglas | `lib/domain/listing-reports.ts` |
| Reportes: crear, cola del panel, descartar y pausar | `lib/server/listing-reports.ts` |
| Tabla y pausa del panel | `listing_reports`; `listings.panel_paused_at` y `panel_pause_reason` |
| Página para reportar | `app/[locale]/(app)/report/[listing]/` (`/es/report/<id>`, noindex) |
| Cola del panel | `app/admin/reports/` |

## Ranking

Puntaje de negativo a 100 por publicación (alcance 79–88). Lo recalcula cada noche el proceso `rank-listings` y es el orden por defecto de Explorar y de las páginas por categoría; cuando se ordena por precio o por calificación, el ranking desempata.

| Componente | Puntos | De quién |
| --- | --- | --- |
| Calificación: 40 × (promedio ajustado / 5) | 0 a 40 | Host |
| Respuesta en 24 h: 20 × tasa ajustada | 0 a 20 | Host |
| Reservas completadas en 12 meses: 20 × (reservas / 10, máximo 1) | 0 a 20 | Host |
| Listing completo: 2 por cada extra | 0 a 10 | Publicación |
| Bono de los primeros 30 días desde la primera aprobación | 10 | Publicación |
| Cada cancelación del Host en 6 meses | −15 | Host |
| Cada No se presentó del Host en 6 meses | −20 | Host |

Decisiones del 14 de diciembre (alcance, sección 5):

- **Por publicación**: lo del Host lo comparten todas sus publicaciones; "completo" y el bono son de cada una.
- **Promedio ajustado bayesiano**, con m = 5: (suma de estrellas + 5 × promedio de la plataforma) / (número de reviews + 5). Así una sola review de 5 estrellas no le gana a veinte de 4.8. Mientras la plataforma no tenga reviews, el promedio base es 4.5: todo Host sin reviews suma 36.
- **Respuesta en 24 h** (15 de diciembre): tasa ajustada con el mismo bayesiano, m = 5: (respondidas en 24 h + 5 × tasa de la plataforma) / (recibidas + 5), sobre las solicitudes de 12 meses. Sin solicitudes en la plataforma, la tasa base es 1. Detalle en `docs/solicitudes.md`.
- **Listing completo**, 2 puntos por cada extra más allá del mínimo para publicar: 8 fotos aprobadas o más, título y descripción en los dos idiomas, reglas, al menos 3 incluidos o equipo del catálogo y precio por día.
- El puntaje se redondea a la centésima. Empates: la publicada más recientemente primero, luego por id.
- Los pesos son un punto de partida: se ajustan en `RANKING_WEIGHTS`.

### Lo que todavía vale 0

Las etapas que traen cada dato llenan su parte en `hostInputs` y `platformMean` (`lib/server/ranking.ts`). La respuesta en 24 h ya la llena la N6:

| Dato | Etapa |
| --- | --- |
| Reviews y promedio de la plataforma | N11 |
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

Página pública de una publicación, sin sesión: `/es/listings/<slug>-<id>` y `/en/listings/<slug>-<id>`.

- **Quién se ve**: publicada, de un Host con identidad verificada y cuenta sin anonimizar (`publicListingCondition`, que también usarán Explorar y las categorías). Borradores, publicaciones en revisión, pausadas o rechazadas devuelven 404.
- **Qué nunca sale**: la dirección exacta y sus coordenadas, los ids de cuenta, las fotos sin aprobar. El mapa usa el centro del área aproximada guardado con la publicación y solo carga Mapbox cuando el visitante toca "Ver el área en el mapa" (cada carga cuenta en la cuota mensual).
- **Idioma**: los textos van en el idioma del visitante si el Host escribió título y descripción en ese idioma; si no, en el original, con el aviso "Solo disponible en español" o "Only available in English". Nunca se traducen. Los nombres del catálogo (tipo, zonas, incluidos, equipo) sí van en el idioma del visitante.
- **Tarifas**: por hora con mínimo, por día, hora extra y limpieza, con montos en formato de EE. UU. (`lib/format.ts`). Debajo, "Al precio se suma 5% de Pago Protegido", con la tasa vigente de `fee_settings`. La ficha no calcula totales: cómo se combinan horas, limpieza y comisión lo resuelve la cotización (N7).
- **Disponibilidad**: un mes con los días que tienen horas libres y, para el día elegido (`?date=`), los tramos donde cabe una reserva del mínimo de horas (o de 30 minutos si no hay mínimo), desde la siguiente media hora. Las horas libres son el horario semanal menos los bloqueos manuales y las reservas con su margen; el público no distingue unos de otros. Un tramo que cruza la medianoche cuenta para los dos días. El calendario va desde hoy hasta un año (es solo un límite de navegación). Sin horario semanal, la ficha lo dice y no aparece en Explorar.
- **Pedir una cotización** llega con las solicitudes (N6). Hoy la ficha muestra la disponibilidad y el bloque de Pago Protegido.
- **SEO**: título y descripción de la publicación, canonical y `hreflang` (`alternatesFor`), imagen Open Graph de la portada. El `sitemap` (solo en producción, se regenera cada hora) incluye las fichas públicas con horario.
- **Host**: en su publicación publicada ve "Ver la ficha pública" y, si se quedó sin horario semanal, el aviso de que no aparece en Explorar.

### URLs legibles

Decisión del 14 de diciembre: las fichas usan URLs legibles para Google, `/<idioma>/listings/<slug>-<id>`.

- El slug sale del título que ve el visitante en ese idioma: sin acentos, en minúsculas, con guiones y hasta 60 caracteres sin cortar palabras (`slugify`). Por eso una ficha bilingüe tiene un slug por idioma, y `hreflang` enlaza las dos (`alternatesForPaths`).
- Solo el id encuentra la publicación. Una URL sin slug, con el slug de un título anterior o con el slug del otro idioma redirige con 308 (permanente) a la actual, conservando `?date=`. Cambiar el título nunca rompe un enlace.
- El sitemap lista cada ficha con su slug en cada idioma.

## Explorar

`/es/explore` y `/en/explore`, sin sesión. Una sola página para buscar (prototipo "Explorar").

- **Qué aparece**: lo mismo que la ficha pública (`publicListingCondition`) y además con horario semanal (decisión del 14 de diciembre).
- **Filtros, todos en la URL** (`parseExploreParams` y `exploreQuery`): así una búsqueda se puede compartir, funciona sin JavaScript (enlaces y un formulario GET) y un valor inválido se ignora en vez de dar error.
  - `q`: texto en títulos, descripciones y nombres del tipo, en los dos idiomas, sin distinguir acentos ni mayúsculas (`translate` en SQL; no hace falta `unaccent`). Todas las palabras deben aparecer.
  - `kind`: pestañas Todo, Locaciones o Servicios, con su número.
  - `type`: tipo del catálogo. Un tipo activo vive en su página de categoría (abajo): `/explore?type=` redirige allí con 308 y conserva los demás filtros (`explorePath`).
  - `zone`: locaciones de esa zona y servicios que la cubren o cubren toda Miami (decisión del 14 de diciembre; sin límites geográficos).
  - `cap`: personas mínimas. Solo aplica a locaciones; los servicios siguen en los resultados.
  - `rate`, `max`: precio por hora o por día y precio máximo en dólares enteros. "Por día" muestra solo las que tienen precio por día.
  - `date`, `busy`: con fecha, solo las que tienen horas libres ese día para una reserva de su mínimo; con "mostrar también los ocupados", todas, con su etiqueta "Libre" u "Ocupado ese día". Se usa la misma regla que la ficha.
  - `sort`: por defecto el ranking; "Precio más bajo" y "Mejor calificados" desempatan con el ranking (alcance 412). Mientras no haya reviews (N11), todas tienen la misma calificación ajustada y el orden por calificación es el del ranking. Sin ranking todavía, al final.
  - `page`: 24 por página.
  - `view`: `list` (por defecto) o `map`. No es un filtro: no cuenta en "Filtros (n)" ni en "Quitar filtros".
- **Privacidad**: el puntaje del ranking ordena en el servidor y nunca llega al navegador; las tarjetas no llevan datos de la cuenta del Host.
- **Tarjeta**: portada, tipo, zona (o zonas que cubre el servicio), capacidad, precio de la tarifa elegida con su mínimo, "Fundador" y, con fecha, si está libre. Toda la tarjeta enlaza a la ficha y lleva la fecha elegida.
- **SEO**: `/explore` sin filtros es indexable, con canonical y `hreflang`. Con filtros, `noindex, follow`: las combinaciones infinitas no deben llenar el índice. Las páginas para Google son `/explore` y las de categoría.
- **Escala**: los filtros corren en SQL. La disponibilidad del día, el orden y la página corren en TypeScript sobre el conjunto filtrado (cientos de publicaciones en Fase 1). Con miles, el orden y la página pasan a SQL.
- En teléfono y tablet, los filtros van dentro de "Filtros (n)"; en escritorio, en una columna fija a la izquierda.

## Categorías

Una página por cada tipo activo del catálogo (decisión del 14 de diciembre): Explorar con ese tipo ya elegido, con URL legible en cada idioma y un título y una introducción propios.

- **URLs**: `/es/miami/<slug_es>` y `/en/miami/<slug_en>` (por ejemplo `/es/miami/lofts-y-estudios` y `/en/miami/lofts-and-studios`). Columnas `slug_es` y `slug_en` de `listing_types`, únicas. Se crean con el tipo a partir de su nombre en cada idioma (`categorySlug`) y **no cambian nunca**, igual que la clave: Google y la gente guardan esas URLs. Si un nombre nuevo da una URL que ya usa otro tipo, el panel responde "Otro tipo ya usa esa URL".
- **Redirecciones (308)**: la URL del otro idioma (el selector de idioma conserva la ruta) lleva a la del idioma de la página, y `/explore?type=<clave>` lleva a la categoría. Un slug desconocido o de un tipo inactivo da 404; un tipo inactivo vuelve a `/explore?type=`.
- **Textos**: `page_title_*` (hasta 80 caracteres) y `page_intro_*` (hasta 400), escritos en la migración para los 17 tipos iniciales. El admin los cambia en Panel → Catálogo → Editar, con motivo en `audit_log`. Si uno queda vacío, la página usa el genérico de `messages` ("{tipo} en Miami").
- **SEO**: canonical y `hreflang` con la URL de cada idioma; con filtros, `noindex, follow`. El sitemap lista las categorías con al menos una publicación en Explorar (las vacías no aportan nada a Google). La ficha enlaza el nombre de su tipo a su categoría.
- **Enlaces**: las pastillas de tipo, las pestañas, las etiquetas, el orden, la paginación y el mapa usan `explorePath`, que elige entre `/miami/<slug>` y `/explore` según el tipo.

## Mapa

Vista "Mapa" de Explorar y de las categorías (`view=map`), con los mismos filtros.

- **Mapbox solo carga cuando la persona elige "Mapa"** (`ExploreMapLazy`): cada carga cuenta para la cuota gratuita (`docs/mapa.md`).
- **Privacidad**: cada locación es su **círculo de área aproximada** (800 m alrededor del centro aproximado guardado), nunca un punto, igual que en la ficha. La etiqueta de precio va sobre ese círculo; zoom máximo 14 (barrio). Al navegador solo llegan id, URL, título, precio y el centro aproximado.
- **Qué sale**: todas las locaciones que cumplen los filtros (no solo la página actual), en el orden de la lista. Los servicios no salen: cubren zonas, no tienen dirección; un aviso dice cuántos quedan fuera y enlaza a la lista.
- Cada etiqueta de precio es un botón; abre un globo con el título y "Ver la publicación", que lleva a la ficha con la fecha elegida.
- Sin token de Mapbox, o si Mapbox falla, se muestra "El mapa no está disponible en este momento".

## Perfil del Host

`/es/hosts/<id>` y `/en/hosts/<id>`, sin sesión (alcance 416; decisiones del 14 de diciembre). Se abre con "Ver perfil del Host" desde cada ficha.

- **Dirección**: el `id` es el de la fila del perfil de Host (`profiles.id`), nunca el id de la cuenta.
- **Fuera de Google**: `noindex, follow` y sin entrada en el sitemap.
- **Quién se ve**: un perfil de Host con identidad verificada y cuenta sin anonimizar, igual que las fichas. Si no, 404.
- **Nombre**: el nombre y la inicial del apellido (`publicHostName`: "Marcos López Pérez" → "Marcos L."). El nombre es de la cuenta: se cambia en el "Mi perfil" de cliente y se copia al perfil de Host en la misma transacción. Las fichas usan el mismo nombre público. El nombre completo, el email y el teléfono nunca llegan a estas páginas.
- **Qué muestra**:
  - badge de identidad, calificación, reservas completadas, "Host fundador" y "Host en Miami desde";
  - la presentación de Host, en su idioma original;
  - la marca de cancelaciones y "No se presentó" de los últimos 6 meses;
  - sus publicaciones visibles (todas las publicadas, con o sin horario, en el orden del ranking);
  - las reviews.
- **Lo que todavía vale 0**: reservas, cancelaciones y reviews llegan en N7 a N11. Hasta entonces `hostHistory` devuelve 0 y la página dice "Sin reviews todavía" y "Sin cancelaciones en los últimos 6 meses". Esto también es cierto: todavía no hay reservas.
- **Mi perfil de Host** (`/host/profile`, menú de cuenta en Modo Host): el Host edita "Sobre ti como Host", que es independiente de la presentación de cliente, y ve su nombre público. Con la identidad verificada, enlaza a "Así te ven los clientes". La foto de perfil llega con su propia etapa; mientras tanto se muestran las iniciales.

## Landing

`/es` y `/en` (alcance 46–47; prototipo "Inicio"). Indexable, con canonical y `hreflang`.

- **Portada**: "Quiero contratar" o "Quiero ofrecer".
  - Contratar es un formulario GET a Explorar con texto, zona y fecha. Funciona sin JavaScript y "Buscar" es el único botón coral.
  - Ofrecer lleva a "Publica tu espacio".
  - Debajo van las comisiones, que se leen de `fee_settings`.
  - El collage usa las portadas de las 3 primeras publicaciones destacadas que tienen foto. Con menos de 3, la portada queda solo con texto (los puntos de confianza van más abajo, en Pago Protegido).
- **Explora por categoría**:
  - Mosaicos para las categorías con publicaciones en Explorar (misma visibilidad), con su número, de más a menos, hasta 8 (`categoryTiles`). La foto es la portada de la mejor publicación de la categoría según el ranking.
  - Debajo van enlaces a **todas** las categorías activas: así Google llega a cada página de categoría desde la portada.
- **Destacados**: las 4 primeras de Explorar en su orden por defecto (el ranking). La sección no aparece si no hay ninguna.
- **Cómo funciona, Pago Protegido y oferta de fundadores**: los porcentajes salen de `fee_settings` y el contador de fundadores es real (`countFounders`).
- **Testimonios**: los del prototipo son ficticios (decisión del 14 de diciembre). Se muestran solo en local y staging, con el aviso "Testimonios de ejemplo para diseñar" (`showsSampleTestimonials`). En producción la sección no existe hasta tener testimonios reales con permiso.

## Reportes de fotos

"No coincide con las fotos" (alcance 91 y 185; decisiones del 14 de diciembre de 2026).

- **Quién reporta**: cualquier persona con sesión, sobre una publicación publicada que no es suya.
  - El enlace está en la ficha, debajo de Pago Protegido. Sin sesión, la página de reporte pide entrar y vuelve.
  - Escribe qué no coincide: obligatorio, de 10 a 1000 caracteres.
  - Uno abierto por persona y publicación (índice único). Si ya tiene uno, la página lo dice en lugar del formulario.
- **Quién lo ve**: quien reporta lee los suyos (RLS). El Host nunca ve los reportes ni quién los hizo. Lo demás lo lee el servidor.
- **Cola del panel** (`/admin/reports`): publicaciones con reportes abiertos, el más antiguo primero. Todo el panel la ve; deciden Admin y Soporte, siempre con motivo en `audit_log`.
  - **Descartar**: cierra los reportes abiertos de esa publicación.
  - **Pausar**: la publicación queda `paused` con `panel_paused_at` y `panel_pause_reason`, sale de Explorar y de su página y se cierran todos sus reportes abiertos. El Host recibe aviso (campana y email) con el motivo.
  - En los dos casos, quien reportó recibe un aviso solo en la campana que no dice si se pausó o se descartó.
  - Ambas acciones exigen al menos un reporte abierto: el panel pausa en respuesta a reportes, no por su cuenta.
- **Cómo vuelve**: el Host no puede reanudarla con "Reanudar".
  - Cambia las fotos (puede borrar por debajo de 5 mientras está oculta) y la envía a revisión, aunque no haya cambios revisables.
  - Para enviarla necesita al menos 5 fotos entre aprobadas y nuevas.
  - El panel la ve en la cola de cambios, con el motivo de la pausa y todas sus fotos. Al aprobarla vuelve a `published`, se limpia la pausa, se recalcula su ranking y el Host recibe "Tu publicación volvió". Si se rechaza, sigue pausada con el motivo del rechazo.
