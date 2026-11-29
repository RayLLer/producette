# Modo Host y cuenta de cobro (Stripe Connect, Accounts v2)

Toda cuenta nace como Cliente y puede activar un perfil Host (alcance 57). El Host cobra con una cuenta de Stripe Connect (alcance 60): Stripe verifica sus datos y su cuenta bancaria.

| Pieza | Dónde |
| --- | --- |
| Regla del estado de cobros y de los avisos | `lib/domain/host-payouts.ts` |
| Activar, crear la cuenta, enlaces de Stripe, aplicar el estado | `lib/server/host.ts` |
| Columnas que guarda Producette | `lib/server/stripe/account-status.ts` → tabla `host_stripe_accounts` |
| Webhook v2 (requisitos y `stripe_transfers`) | `lib/server/stripe/handlers/v2-account.ts`, por el repartidor único |
| Botón "Activar Modo Host" | `/<idioma>/become-a-host` |
| Panel del Host | `/<idioma>/host` |
| Enlaces a Stripe | `/<idioma>/host/payouts/onboarding`, `/return` y `/dashboard` |

## Flujo

1. **Activar Modo Host** (Publica tu espacio): crea el perfil Host con el nombre del perfil Cliente, cambia al Modo Host y abre el Panel del Host. Es gratis y no crea nada en Stripe. Repetirlo no duplica nada.
2. **Panel del Host**: muestra los pasos que faltan: identidad verificada, cobros y, desde N3, publicaciones. El botón coral es el primer paso pendiente.
3. **Configurar cobros** (acción del servidor, POST): crea la cuenta de Stripe una sola vez y abre el formulario de Stripe.
   - Accounts v2 con la configuración `recipient` y `stripe_transfers` pedido.
   - Panel `express`. La plataforma cobra las comisiones y cubre las pérdidas.
   - País `us`, moneda `usd` y el idioma de la persona.
   - La clave de idempotencia es `host-account-<user_id>`: dos clics crean una sola cuenta.
4. **Al volver de Stripe** (`/host/payouts/return`), Producette lee la cuenta en ese momento y guarda su estado. Volver no significa que terminó: el webhook v2 la mantiene al día después.
5. Si el enlace venció, Stripe manda a `/host/payouts/onboarding`, que crea uno nuevo. Esa ruta es un GET y **nunca crea cuentas**.
6. Con la cuenta lista, "Abrir mi panel de Stripe" crea un enlace de un solo uso al panel Express, donde el Host ve sus pagos y cambia su banco.

Los enlaces de Stripe vencen pronto y son de un solo uso: se crean al hacer clic y nunca se guardan.

## Estados que ve el Host

| Estado | Cuándo | Qué ve |
| --- | --- | --- |
| `not_started` | Sin cuenta de Stripe | "Configurar cobros" |
| `in_progress` | `stripe_transfers` pendiente, sin requisitos vencidos | "Continuar en Stripe" |
| `action_needed` | Requisitos `currently_due` o `past_due`, o `stripe_transfers` restringido | "Completar datos en Stripe" |
| `ready` | `stripe_transfers` = `active` | "Abrir mi panel de Stripe" |
| `rejected` | `rejected` o `unsupported` | "Escríbenos" |

El dinero solo se transfiere con `stripe_transfers` = `active` (CLAUDE.md). Cualquier valor desconocido cuenta como pendiente.

## Avisos

Cuando el estado cambia, en la campana y por email (`email_outbox`, en la misma transacción):

- `host-payouts-ready`: la cuenta quedó lista.
- `host-payouts-action-needed`: Stripe pide más datos.

Si el estado no cambia, no se repite el aviso. Los demás cambios (por ejemplo, empezar el formulario) no avisan.

## Probar en la sandbox

1. `npm run stripe:listen` y `npm run stripe:listen:v2` en dos terminales. Si las firmas fallan (400), `npm run stripe:secret` y reinicia `npm run dev`.
2. Activa el Modo Host con un usuario de prueba y pulsa "Configurar cobros".
3. En el formulario de Stripe usa los datos de prueba: el código SMS `000000`, el SSN `000-00-0000`, la ruta bancaria `110000000` y la cuenta `000123456789`.
4. Al volver, el panel debe decir que la cuenta está lista. Si no, se actualiza cuando llega el webhook. En la base, `host_stripe_accounts.transfers_status` = `active`.
