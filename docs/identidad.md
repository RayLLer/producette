# Verificación de identidad (Stripe Identity)

KYC una sola vez por persona, antes de pagar, cobrar, publicar o enviar una cotización (alcance 15, 58 y 247).

| Pieza | Dónde |
| --- | --- |
| Reglas: opciones de Stripe, estados, motivos de error | `lib/domain/identity.ts` |
| Iniciar la verificación, estado, `requireVerified()`, manejador de eventos | `lib/server/identity.ts` |
| Intentos | tabla `identity_verifications`, solo del servidor |
| Marca de "verificada" | `accounts.identity_verified_at` |
| Página | `/<idioma>/account/verification` |
| Insignia | `components/site/identity-badge.tsx` |

## Qué se pide

Decisión del 29 de noviembre de 2026, igual para Clientes y Hosts:

- **Documento**: licencia de conducir, documento nacional o pasaporte, de más de 100 países.
- **Selfie** comparada con la foto del documento (`require_matching_selfie`).
- **Captura en vivo** (`require_live_capture`): el documento se fotografía con la cámara en ese momento; no se puede subir una imagen guardada.
- **Sin número del Seguro Social**: solo existe en EE. UU. y dejaría fuera a extranjeros.

Stripe cobra $1.50 por verificación **completada**, con la selfie incluida; las primeras 50 son gratis. Las sesiones abandonadas no se cobran.

## Datos

Producette guarda solo el **estado**, el **id de la sesión** y el **código del último error**. Las imágenes del documento y la selfie, el nombre, la fecha de nacimiento y el número del documento quedan en Stripe. La selfie es un dato biométrico: la Política de Privacidad definitiva debe mencionarlo (revisión del abogado, N13).

## Flujo

1. "Verificar mi identidad" crea primero la fila del intento y después la sesión en Stripe, con la clave de idempotencia `identity-<id del intento>`. Si la sesión anterior sigue abierta, se reutiliza.
2. La persona completa la verificación en la página de Stripe, que la devuelve a `/<idioma>/account/verification`.
3. **El estado solo lo cambia el webhook** (`identity.verification_session.*`, por el repartidor único):

| Evento | Efecto |
| --- | --- |
| `processing` | "Estamos revisando" |
| `requires_input` | Guarda el motivo y avisa en la campana **y por email**, porque la persona tiene que actuar |
| `verified` | Marca `accounts.identity_verified_at`, muestra la insignia y avisa en la campana **y por email** |
| `canceled` | El próximo intento crea una sesión nueva |

- Un intento verificado nunca baja de estado, aunque los eventos lleguen desordenados.
- Las sesiones que Producette no creó, o con otra persona en los metadatos, se ignoran.

## Exigirla

```ts
const viewer = await requireOnboardedUser();
await requireVerified(viewer); // sin verificar → /<idioma>/account/verification
```

Se usa a partir de N3 (publicar), N7 (enviar una cotización) y N8 (pagar). La cuenta de cobro del Host tiene además su propia verificación en Stripe Connect.

## Probar en la sandbox

Con `npm run dev` y `npm run stripe:listen` en marcha, en "Verificación" pulsa "Verificar mi identidad". En modo de prueba, la página de Stripe ofrece botones para simular una verificación aprobada o rechazada, sin documento real.

**Si los webhooks responden 400 en local**: el secreto del Stripe CLI cambia cuando se renueva su sesión, más o menos cada 90 días. Ejecuta `npm run stripe:secret`, que copia el secreto actual a `.env.local` sin mostrarlo, y reinicia `npm run dev`.
