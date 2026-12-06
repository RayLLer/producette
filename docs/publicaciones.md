# Publicaciones (listings)

N3 en cuatro partes: (1) catálogo y panel, (2) publicaciones y formulario del Host, (3) fotos, (4) envío a revisión, revisión del admin y número de fundador. Este documento cubre la parte 2.

| Pieza | Dónde |
| --- | --- |
| Reglas: precios en centavos, textos bilingües, límites, área de Miami, lo que falta para enviar | `lib/domain/listings.ts` |
| Lectura y escritura (con autorización sobre cada publicación) | `lib/server/listings.ts` |
| Acciones del servidor | `app/[locale]/(app)/host/listings/actions.ts` |
| Mis publicaciones (pestañas Locaciones y Servicios) | `/<idioma>/host/listings` |
| Nueva publicación | `/<idioma>/host/listings/new` |
| Formulario | `/<idioma>/host/listings/<id>` |
| Mapa para marcar el lugar | `components/map/location-pin-map.tsx` |

## Estados

`draft` (borrador) → `in_review` (en revisión) → `published` (publicada) o `rejected` (rechazada); una publicada puede quedar `paused` (pausada). En esta parte solo existen los borradores: el envío a revisión, la aprobación y la pausa llegan en la parte 4. El Host edita sus borradores y sus publicaciones rechazadas.

## Qué guarda una publicación

- **Clase y tipo**: locación o servicio, y su tipo del catálogo (`docs/catalogo.md`). Se eligen al crearla y no cambian.
- **Textos bilingües** (alcance 71): título, descripción, reglas, otros incluidos, estacionamiento y acceso de carga. El idioma principal es obligatorio en el título (al crear) y en la descripción (para enviar); el otro idioma es opcional. Se muestran tal como los escribe el Host, sin traducción automática.
- **Precio** en centavos: por hora (obligatorio) con mínimo de horas (1 a 24), por día, hora extra y, en locaciones, limpieza. Los servicios se cobran igual (decisión del 1 de diciembre). El Host escribe dólares (`150`, `150.50`, `$1,500`).
- **Detalles**: capacidad (locaciones), servicios incluidos y equipo del catálogo, Reserva Inmediata, permisos de rodaje (locaciones) y exigencia de COI.
- **Ubicación de una locación** (decisión del 1 de diciembre): zona (el barrio de la ficha), dirección escrita y un punto en el mapa. El Host toca el mapa, arrastra el marcador o escribe las coordenadas. El punto tiene que estar en el área de Miami. No se usa el buscador de direcciones de Mapbox.
- **Zonas de un servicio**: las que cubre o "Todo Miami". Sin dirección ni mapa.

## Privacidad de la ubicación

- La dirección y el punto exactos viven en `listing_locations`, que **solo lee su Host** (RLS). En la N8 la leerá también el cliente que pagó.
- La publicación guarda el **centro aproximado** (`approx_lat`, `approx_lng`), calculado con `approximateAreaCenter` y un aleatorio seguro **solo cuando el punto cambia** (`docs/mapa.md`). Guardar otros campos no lo mueve.

## Quién lee y quién escribe

| | Borrador | Publicada | Dirección exacta |
| --- | --- | --- | --- |
| Su Host | Lee | Lee | Lee |
| Otro usuario o anónimo | No | Lee | No |

El navegador no escribe ninguna de estas tablas: crear y guardar pasan por las acciones del servidor, que comprueban la sesión, validan con Zod y, dentro de la transacción, que la publicación es del Host y está en un estado editable. Una publicación ajena responde 404.

## Lo que falta para enviarla a revisión

`missingForReview()` lo calcula y el formulario lo muestra al lado:

- título y descripción en el idioma principal, precio por hora y mínimo de horas;
- locaciones: capacidad, zona, dirección y punto, y la declaración de propiedad o autorización (se firma al enviar, en la parte 4);
- servicios: zonas o Todo Miami;
- al menos 5 fotos (parte 3).
