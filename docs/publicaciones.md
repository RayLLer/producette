# Publicaciones (listings)

N3 en cuatro partes: (1) catálogo y panel, (2) publicaciones y formulario del Host, (3) fotos, (4) envío a revisión, revisión del admin y número de fundador. Este documento cubre las partes 2, 3, 4a y 4b.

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

Desde la N5, el panel también puede pausar una publicación reportada (`panel_paused_at`): sigue `paused`, pero el Host no la reanuda con el botón y vuelve solo cuando el panel aprueba su revisión. Ver `docs/explorar.md` → Reportes de fotos.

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

## Fotos (parte 3)

| Pieza | Dónde |
| --- | --- |
| Reglas: rutas, tipos aceptados, tope, orden | `lib/domain/photos.ts` |
| Procesado con sharp (con tests de privacidad) | `lib/server/image-processing.ts` |
| Subida, procesado, orden y borrado | `lib/server/photos.ts` |
| Acciones y componente del formulario | `app/[locale]/(app)/host/listings/[id]/photo-actions.ts` y `photo-manager.tsx` |
| Tabla | `listing_photos` (una fila por foto ya procesada; `position` 0 es la portada) |
| Limpieza de originales huérfanos | `lib/server/jobs/clean-photo-uploads.ts` (cada noche) |

Flujo, una foto a la vez (los archivos nunca pasan por una Server Action, que tiene un límite de 1 MB):

1. **Pedir la subida**: el servidor comprueba que la publicación es del Host y editable, el tipo declarado (JPEG, PNG, WebP o HEIC de hasta 25 MB) y el tope de 20 fotos. Devuelve una URL firmada para subir el original al bucket **privado** `photo-uploads`, en `<publicación>/<uuid>`. El navegador nunca elige la ruta.
2. **Subir**: el navegador sube el original directo a Storage con esa URL.
3. **Procesar**: el servidor descarga el original y lo procesa con sharp:
   - aplica la orientación de la cámara;
   - **quita todos los metadatos**: EXIF, GPS, modelo de cámara, ICC y XMP;
   - genera tres anchos en WebP (400, 800 y 1600 px), sin agrandar fotos chicas.

   Las variantes se publican en el bucket público `listing-photos` y se guarda la fila. El original **se borra siempre**, salga bien o mal.
4. Las fotos se muestran con `srcset`: el navegador elige el ancho que necesita.

Reglas:
- **Mínimo 5 fotos para enviar a revisión** (decisión del 1 de diciembre) y **máximo 20** (decisión técnica, para acotar el almacenamiento).
- **La primera es la portada.** El Host las reordena con "antes/después" y puede eliminarlas. Al eliminar, se borran la fila y las tres variantes, y el orden no deja huecos.
- **Se rechazan**:
  - lo que no es una imagen;
  - las fotos cuyo lado más corto mide menos de 400 px;
  - las de más de 50 megapíxeles.
- **HEIC del iPhone**: el sharp instalado no lo lee, porque sus binarios solo traen AVIF. La foto se rechaza con un mensaje que pide compartirla como JPEG o cambiar la cámara a "Más compatible".
- **Originales huérfanos**: un original que nadie procesó (por ejemplo, porque se cerró el navegador a mitad de la subida) puede traer GPS. Cada noche, el job `clean-photo-uploads` borra los que tienen más de 24 horas.

Quién lee `listing_photos`: las fotos de una publicación publicada, cualquiera; las de un borrador, solo su Host. El navegador no escribe la tabla ni los buckets.

## Revisión y publicación (parte 4a)

| Pieza | Dónde |
| --- | --- |
| Reglas: qué falta, cambios de estado, número de fundador | `lib/domain/listings.ts` |
| Enviar, pausar, aprobar y rechazar (transacciones con la fila bloqueada) | `lib/server/listing-review.ts` |
| Host: enviar, pausar y reanudar | `app/[locale]/(app)/host/listings/[id]/review-*.ts(x)` |
| Panel: cola y detalle | `/admin/review` y `/admin/review/<id>` |

**Cambios de estado** (`canChangeStatus`):

| Acción | Quién | De | A |
| --- | --- | --- | --- |
| Enviar a revisión | Host | borrador o rechazada | en revisión |
| Aprobar | Admin o Soporte, con motivo | en revisión | publicada |
| Rechazar | Admin o Soporte, con motivo | en revisión | rechazada |
| Pausar | Host, sin revisión | publicada | pausada |
| Reanudar | Host, sin revisión | pausada | publicada |

**Para enviarla**, el servidor recalcula desde la base (nunca desde el navegador) lo que falta:
- lo de la publicación (textos, precio, detalles, ubicación o zonas, 5 fotos);
- **la identidad verificada** (alcance 247);
- **la cuenta de cobro creada** (plan N3).

Las locaciones firman en ese paso la **declaración de propiedad o autorización** (alcance 69), que se guarda con su fecha. Mientras está en revisión, el Host no la edita.

**Al aprobar**:
- Pasa a publicada y guarda la fecha de la primera publicación.
- Si el Host todavía no es fundador y quedan lugares de los 100, recibe el siguiente número (`founderNumberFor`; decisión del 1 de diciembre: al aprobarse su primera publicación, un solo contador). El conteo se hace bajo un candado (`pg_advisory_xact_lock`), así dos aprobaciones a la vez nunca dan el mismo número.
- Queda en `audit_log` con el motivo.
- El Host recibe un aviso en la campana y por email; si quedó como fundador, también el aviso de fundador.

**Al rechazar**: el motivo queda en `audit_log` y en la publicación, y el Host lo ve en el formulario y en el aviso (campana y email). Corrige y la envía de nuevo.

**Pausada**: no aparece en Explorar ni recibe solicitudes nuevas (N5 y N6). Las reservas ya contratadas siguen. Reanudar no pasa por revisión (decisión del 13 de diciembre).

## Editar una publicada (parte 4b)

Decisiones del 13 de diciembre (alcance, sección 5). Reglas en `lib/domain/listing-revisions.ts`, servidor en `lib/server/listing-revisions.ts`.

| Se aplica al momento | Espera la revisión del panel |
| --- | --- |
| Precio, mínimo de horas, día, hora extra, limpieza | Título y descripción (y el idioma principal) |
| Reglas, incluidos y otros incluidos | Zona y dirección exacta de una locación |
| Reserva Inmediata, permisos de rodaje, COI | Zonas de un servicio o Todo Miami |
| Capacidad, estacionamiento, acceso de carga | Fotos nuevas |
| Eliminar y reordenar fotos (si quedan al menos 5 visibles) | |

- **Cambio pendiente** (`listing_revisions`, uno abierto por publicación): guarda los campos que esperan revisión. Mientras tanto, el público ve la versión aprobada.
  - La dirección nueva vive ahí y **solo la lee su Host** (RLS).
  - El centro aproximado nuevo se calcula una vez, al mover el punto, y pasa a la publicación al aprobarse.
- **Fotos nuevas** de una publicada se guardan con `approved = false`: no se ven en público hasta que se aprueba el cambio.
  - Eliminar o reordenar se aplica al momento, pero una publicada nunca baja de 5 fotos visibles.
- **Estados del cambio**:
  - **en preparación** → **en revisión** ("Enviar cambios a revisión") → **aprobado**, que lo aplica a la publicación;
  - si el panel lo **rechaza**, vuelve a "en preparación" con el motivo y sin perder nada;
  - el Host puede **descartarlo**, y entonces se borran las fotos nuevas.
- **Mientras está en revisión**, esos campos no cambian. Si el formulario intenta cambiarlos, no se guarda nada y se explica por qué. Los campos que se aplican al momento sí se pueden guardar, si los otros quedan como se enviaron.
- **Volver a los valores aprobados**, sin fotos nuevas, cierra el cambio pendiente solo.
- **Panel**: la cola de `/admin/review` tiene dos listas, publicaciones nuevas y cambios. Cada cambio se ve en `/admin/review/changes/<id>` como "Ahora" frente a "Cambio propuesto", con las fotos nuevas. Se aprueba o rechaza con motivo (`audit_log`: `listing.changes.approve` o `listing.changes.reject`). El Host recibe el aviso en la campana y por email.
