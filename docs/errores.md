# Errores: Sentry

Cómo se reportan los errores de Producette, qué datos llegan a Sentry y cómo se prueba.

| Pieza | Dónde |
| --- | --- |
| Servidor (rutas, Server Components, Server Actions) | `sentry.server.config.ts`, cargado desde `instrumentation.ts` |
| Errores de cada petición | `onRequestError` en `instrumentation.ts` |
| Navegador | `instrumentation-client.ts` |
| Runtime edge (hoy sin uso) | `sentry.edge.config.ts` |
| Error que rompe el layout raíz | `app/global-error.tsx` |
| Política de datos | `lib/sentry-scrub.ts`, con sus tests |

## 1. Cuándo está activo

- **Staging y producción**: siempre. El entorno (`staging` o `production`) sale de `lib/app-env.ts`.
- **Local**: apagado, para no gastar los 5,000 errores al mes del plan gratuito. Para probarlo: `SENTRY_LOCAL=1` (servidor) y `NEXT_PUBLIC_SENTRY_LOCAL=1` (navegador) en `.env.local`. El error llega con la etiqueta `local`.

## 2. Qué datos nunca salen

Hay dos capas:

1. **`dataCollection`** (Sentry 11). Esta versión reemplazó `sendDefaultPii` por `dataCollection`, cuyos valores por defecto **recogen** datos del usuario, cookies, cabeceras, parámetros de URL, cuerpos de petición y respuesta, variables locales y datos de consultas a la base. Producette desactiva todas esas categorías (`SENTRY_DATA_COLLECTION`) y de las cabeceras solo deja `user-agent`, `accept-language`, `referer` y `content-type`.
2. **`beforeSend`** (`scrubEvent`), como red de seguridad:
   - borra cookies, cuerpo y parámetros de la petición;
   - quita las cabeceras que no están en la lista;
   - deja del usuario solo el `id`;
   - reemplaza los emails por `[email]` en mensajes, excepciones, migas de pan y URLs;
   - borra los datos de las migas de pan.

Tampoco se usa Session Replay.

Al capturar un error a mano, usa solo ids internos como contexto, nunca emails, nombres, direcciones, montos de una persona ni cuerpos de webhook:

```ts
Sentry.captureException(err, { tags: { area: 'stripe', op: 'transfer' }, extra: { bookingId } });
```

Los errores de negocio esperados (por ejemplo, una cotización vencida) no se envían: se le muestran a la persona.

## 3. Variables

| Variable | Dónde | Para qué |
| --- | --- | --- |
| `NEXT_PUBLIC_SENTRY_DSN` | `.env.local`, Vercel | A qué proyecto de Sentry se envían los errores. No es secreta |
| `SENTRY_LOCAL`, `NEXT_PUBLIC_SENTRY_LOCAL` | Solo `.env.local` | `1` para probar Sentry en local |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Vercel (Paso 9) | Subir los mapas de código en el build. Sin el token, el build no los sube; así funcionan los builds locales y el CI |

## 4. Prueba

Con `npm run dev` en marcha y las variables de local activadas:

```
npm run sentry:test
```

Llama a `/api/internal/sentry-test`, que lanza un error a propósito. La ruta solo existe fuera de producción y exige `CRON_SECRET`. En Sentry → Issues aparece "Sentry test error (local) …" con el entorno `local`. Desde el Paso 9, con `staging`.
