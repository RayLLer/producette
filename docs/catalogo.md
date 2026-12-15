# Catálogo de publicaciones

Decisiones del 1 de diciembre de 2026 (alcance, sección 5): los tipos de locación y de servicio, los servicios incluidos, el equipo incluido y las zonas de Miami son listas que gestiona el rol admin desde el panel. Desde el 15 de diciembre (N6) también los tipos de producción de una solicitud.

| Pieza | Dónde |
| --- | --- |
| Reglas: clave a partir del nombre, validación de nombres, orden y motivo | `lib/domain/catalog.ts` |
| Lectura y escritura (con bitácora) | `lib/server/catalog.ts` |
| Tablas | `listing_types` (tipos), `listing_features` (servicios incluidos `amenity` y equipo `equipment`) `listing_zones` (zonas) y `production_types` (tipos de producción, N6) |
| Pantalla | `/admin/catalog` |

## Reglas

- **Clave**: sale del nombre en español (minúsculas, sin acentos, con guiones, hasta 40 caracteres) y **no cambia nunca**. La usan las URL de Explorar (por ejemplo, `/miami/rooftops`) y los filtros, así que renombrar no rompe enlaces.
- **Nombres**: en español y en inglés, obligatorios, hasta 60 caracteres. Se muestran según el idioma de la página.
- **Orden**: entero de 0 a 9999; el menor sale primero. "Otro" va al final (999).
- **Desactivar** oculta el elemento en las publicaciones nuevas y en los filtros, pero **no lo borra** de las publicaciones que ya lo usan. No hay borrado.
- **Aplica a** (servicios incluidos y equipo): locaciones, servicios o ambos. El formulario del Host solo muestra lo que aplica a su tipo de publicación.
- Estacionamiento y acceso de carga **no** están en el catálogo: son campos fijos de la publicación (alcance 67).

## Quién puede

| Rol | Ver | Crear, renombrar, reordenar, desactivar |
| --- | --- | --- |
| admin | Sí | Sí, con motivo en `audit_log` |
| soporte | Sí | No |
| finanzas | Sí | No |

Desde el navegador, cualquiera puede **leer** el catálogo (RLS con lectura pública), pero nadie puede escribirlo: las escrituras van por la acción del servidor, que exige `requireRole(['admin'])` y escribe la bitácora en la misma transacción.

## Tipos de producción

Los elige el Cliente al enviar una solicitud (`docs/solicitudes.md`). La migración `20261215133734_booking_requests.sql` carga los 9 aprobados: fotografía, comercial o publicidad, cine o cortometraje, videoclip, contenido para redes, televisión o serie, evento o activación de marca, entrevista o podcast y otro.

## Zonas

Una locación elige **una** zona: el barrio que muestra su ficha. Un servicio elige las zonas que cubre, o "Todo Miami". Explorar filtra por ellas (N5). Los límites geográficos de cada zona siguen abiertos en la N5; hoy la zona la elige el Host.

## Lista inicial

La migración `20261201150759_listing_catalog.sql` carga los 17 tipos aprobados y una propuesta de 14 servicios incluidos y 9 de equipo; `20261201174515_listings.sql`, las 15 zonas aprobadas. El admin las ajusta desde el panel.
