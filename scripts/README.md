# scripts

Scripts de utilidad: seed.ts (datos de prueba para dev y staging), seed-demo.ts (datos de demostración) y otros scripts de mantenimiento.

## Datos de demostración (`npm run seed:demo`)

Carga datos con aspecto de producción para ver la web llena: Explorar, categorías, mapa, landing, fichas y perfiles de Host. Solo corre contra producette-dev o producette-staging; se niega con cualquier otro proyecto o con `NEXT_PUBLIC_APP_ENV=production`.

- **Qué crea**: 8 Hosts con identidad verificada, bio y número de fundador (la regla real: primera aprobación, en orden); 22 publicaciones publicadas (13 locaciones y 9 servicios) que cubren los 17 tipos del catálogo, con fotos, características, horario semanal, área aproximada, algunas horas ocupadas y su ranking. Algunas solo en un idioma, como pasará en producción.
- **Datos**: `scripts/demo/data.ts`. Direcciones y personas son inventadas; las coordenadas caen en barrios reales de Miami.
- **Fotos**: banco gratuito de Pixabay (Pixabay Content License: uso comercial permitido, sin atribución obligatoria). Cada publicación lleva en `data.ts` los ids de sus fotos, elegidas a mano para que correspondan con lo que se anuncia (sin figuras públicas reconocibles ni personajes de películas o series). Necesita `PIXABAY_API_KEY` en `.env.local` (cuenta gratis; la clave sale en pixabay.com/api/docs). Las descargas quedan en `.demo-photos/` (ignorado por git; Pixabay pide guardar las consultas 24 h y descargar las fotos en vez de enlazarlas). Cada foto pasa por el mismo proceso de sharp que una subida de un Host (sin EXIF, WebP en 400/800/1600; Pixabay entrega hasta 1280 px, así que la variante mayor queda en 1280). Para cambiar las fotos de una publicación: edita sus ids, corre `--clean` y vuelve a cargar.
- **Usuarios**: `SEED_EMAIL+demo-<nombre>@…` con `SEED_PASSWORD` (por ejemplo `tu+demo-valentina@…`).
- **Idempotente**: si lo corres otra vez, salta lo que ya existe.
- **Borrar**: `npm run seed:demo -- --clean` quita las publicaciones de demostración y sus fotos, y deja a los Hosts de demostración sin publicaciones ni número de fundador. Las cuentas quedan (borrar una cuenta es anonimizarla).
- **Staging**: workflow **Seed staging** con la casilla **demo** marcada (ver `docs/despliegue.md`).

Los testimonios de ejemplo de la landing no salen de aquí: la landing los muestra sola fuera de producción.
