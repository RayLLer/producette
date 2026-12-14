# Mapa: área aproximada

Cómo muestra Producette la ubicación de una locación antes del pago, sin revelar la dirección exacta (alcance, líneas 48 y 322).

| Pieza | Dónde |
| --- | --- |
| Regla del área (pura, con tests) | `lib/domain/approximate-area.ts` |
| Componente del mapa | `components/map/approximate-area-map.tsx` |
| Carga bajo demanda | `components/map/approximate-area-map-lazy.tsx` |
| Vista previa de desarrollo (no existe en producción) | `/es/dev/map` |
| Mapa de Explorar: un círculo por locación (`docs/explorar.md` → Mapa) | `components/map/explore-map.tsx` |

## 1. Regla de privacidad

Decisión del 28 de noviembre de 2026:

- El mapa público muestra un **círculo de 800 m de radio**, nunca un punto.
- El **centro del círculo no es la dirección**. Es la ubicación exacta movida en una dirección al azar, entre el 20% y el 60% del radio (de 160 a 480 m).
- Ese centro se calcula **una sola vez**, al guardar la dirección, y se guarda con la publicación. Así:
  - el lugar real siempre queda dentro del círculo;
  - ver el mapa muchas veces no revela nada. Si se calculara un desplazamiento nuevo en cada visita, promediando varias se podría deducir el lugar.
- **Las coordenadas exactas nunca llegan al navegador antes del pago.** Al navegador solo viaja el centro aproximado.

Cuando se construya la tabla de publicaciones:
- la ubicación exacta irá en la tabla aparte que solo se lee después del pago (`CLAUDE.md` → Privacidad);
- el centro aproximado irá con la publicación, calculado con `approximateAreaCenter(exacta, aleatorio seguro)`, por ejemplo `() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32`.

## 2. Componente

- Se carga con `ApproximateAreaMapLazy` (`next/dynamic`, sin render en el servidor), **solo cuando se muestra**: cada carga cuenta para las 50,000 gratuitas al mes de Mapbox.
- Recibe el centro aproximado y dibuja el círculo con borde negro punteado y relleno suave. El manual de marca reserva el verde de protección para Pago Protegido, Verificado y seguros, así que no se usa el verde del prototipo.
- Zoom máximo 15 (nivel de calle); gestos cooperativos, para que la página se pueda desplazar en el teléfono sin mover el mapa; limpieza con `map.remove()` al desmontar.
- Sin token o si Mapbox falla, muestra "El mapa no está disponible en este momento".

## 3. Token

- `NEXT_PUBLIC_MAPBOX_TOKEN` llega al navegador, así que **solo puede ser un token público (`pk.`)**, restringido por URL en Mapbox: `http://localhost:3000` y, desde el Paso 9, `https://staging.producette.com`. El de producción se crea en el Paso 9.
- La aplicación **no arranca** si esa variable tiene un token secreto (`sk.`) (`lib/env.ts`, con test).
