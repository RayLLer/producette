# Notificaciones

Centro de notificaciones en la web y por email (alcance 176-178).

| Pieza | Dónde |
| --- | --- |
| Tipos de aviso y reglas (enlace, contador) | `lib/domain/notifications.ts` |
| Crear, listar y marcar como leídos | `lib/server/notifications.ts` |
| Tabla | `notifications`: solo el servidor, sin acceso desde el navegador |
| Campana con contador | `components/site/notification-bell.tsx`, en la barra |
| Página | `/<idioma>/notifications` |
| Email del aviso | `emails/notification-email.tsx`, enviado por `email_outbox` |
| Textos | `messages/*.json` → `Notifications.kinds.<tipo>` |

## Cómo se crea un aviso

Dentro de la misma transacción que el cambio que lo provoca:

```ts
await db.transaction(async (tx) => {
  // …cambio de estado (por ejemplo, llega una solicitud)…
  await notify(tx, {
    userId: hostId,
    kind: 'request-received',     // registrado en NOTIFICATION_KINDS
    params: { listing: 'Rooftop Wynwood' },
    link: '/host/requests/123',   // ruta interna, sin idioma
    email: true,                  // también por email
  });
});
```

- **Sin texto guardado**: la fila guarda el tipo y sus parámetros. El título y el cuerpo salen de `messages` en el idioma de quien lo lee, así que la campana y el email se ven en el idioma de cada persona.
- **El enlace** es una ruta interna sin idioma; la interfaz le agrega `/es` o `/en`. Un enlace externo o mal formado se descarta.
- **Email**: con `email: true`, la misma transacción encola el correo en `email_outbox` (`docs/emails.md` §3). Sale en el próximo `sweep`, en el idioma del destinatario, y solo si la transacción se confirmó. Fuera de producción respeta `EMAIL_ALLOWLIST`.
- **Parámetros**: solo datos que la persona puede ver: ids, nombres de publicaciones, fechas. Nunca secretos, montos internos de comisión ni la dirección exacta antes del pago.

## Agregar un tipo de aviso

1. Agrega el tipo a `NOTIFICATION_KINDS` en `lib/domain/notifications.ts`.
2. Agrega su título y su cuerpo, con los mismos parámetros, en `messages/es.json` y `messages/en.json`, dentro de `Notifications.kinds`.
3. Decide si va también por email. Los críticos (contrato, pago, liberación, reembolso y disputa) van siempre por email.

## Campana y página

- La campana muestra los no leídos (hasta "9+") y se actualiza en cada navegación. Si una etapa necesita avisos al instante, se usará broadcast en un canal privado (`CLAUDE.md`).
- Abrir un aviso lo marca como leído y lleva a su enlace. "Marcar todas como leídas" solo toca los avisos propios.
- Es una página común: no cambia el modo activo.

## Prueba en desarrollo

```
npm run dev
npm run notify:test -- tu+cliente1@gmail.com            # aviso en la campana
npm run notify:test -- tu+cliente1@gmail.com --email    # además, encola el email
npm run sweep                                           # envía la cola
```

La ruta `/api/internal/notification-test` solo existe fuera de producción y exige `CRON_SECRET`.
