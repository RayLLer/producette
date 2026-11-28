# Registro, login y onboarding

Cómo entra una persona a Producette, qué acepta y cómo se publica una versión nueva de los Términos o de la Privacidad.

## 1. Caminos de entrada

| Camino | Ruta que cierra el login |
| --- | --- |
| Registro con email → enlace de confirmación | `/auth/confirm` |
| Google (botón "Continue with Google" en login y registro) | `/auth/callback` |
| Login con email y contraseña | `/auth/continue` |

Los tres terminan en el mismo paso, `postSignInDestination` (`lib/server/onboarding.ts`):

1. Crea el cliente de Stripe si falta. Si Stripe falla, el login sigue; se reintenta antes de cualquier acción con dinero.
2. Si el onboarding está incompleto, lleva a `/<idioma>/onboarding?next=…`.
3. Si está completo, lleva a `next`, validado como ruta interna.

La recuperación de contraseña es la excepción: va directa a elegir la contraseña nueva (`/<idioma>/update-password`).

**Páginas de cuenta** (N1): `/<idioma>/login`, `/sign-up`, `/sign-up/success`, `/forgot-password`, `/update-password` y `/auth-error`. Las direcciones viejas de la plantilla (`/auth/login`, `/auth/update-password`, etc.) redirigen a la página nueva en el idioma de la persona (cookie del sitio o idioma del navegador). Por eso la plantilla de recuperación de Supabase, que apunta a `/auth/update-password`, no necesita cambios.

**Idioma**: con email, el formulario de registro lo guarda en los metadatos del usuario. Con Google, `/auth/callback` lo guarda en el primer login. En ambos casos sale de la cookie `NEXT_LOCALE` (la que pone el sitio al visitar `/es` o `/en`) o, si no existe, del idioma del navegador; por defecto, español.

## 2. Onboarding común

Lo pide el alcance (líneas 55, 56 y 249). Decisiones del 28 de noviembre de 2026:

- **Nombre** visible del perfil Cliente: de 1 a 60 caracteres. Con Google viene prellenado.
- **Aceptación activa de Términos y Privacidad**, en una casilla con enlaces a ambos documentos.
- **"Confirmo que tengo 18 años o más"**, en otra casilla.

Cada aceptación se guarda en `legal_acceptances`: una fila por documento (`terms`, `privacy`, `adult`) y versión, con fecha y hora, IP y navegador. La tabla es **solo de inserción**: nadie puede cambiar ni borrar una fila, ni siquiera el dueño de la base, porque es evidencia legal. También se conserva aunque la cuenta se anonimice.

Para las páginas y acciones que necesitan un usuario con el onboarding completo: `requireOnboardedUser()`.

## 3. Publicar una versión nueva de Términos o Privacidad

Las páginas `/<idioma>/legal/terms` y `/<idioma>/legal/privacy` son **provisionales**: dicen "Documento en preparación" y no se indexan, porque los textos están en revisión legal (alcance, línea 334). Cuando lleguen los textos definitivos o cambie uno:

1. Reemplaza el contenido de la página (hoy los textos están en `messages/*.json` → `Legal`; para un texto largo conviene un archivo por idioma) y quita el `noindex`.
2. En `lib/domain/onboarding.ts`, cambia la versión en `LEGAL_VERSIONS` a la fecha de publicación.
3. Despliega. **Todas las personas tendrán que aceptar la versión nueva** en su próxima visita (decisión del 28 de noviembre). Las aceptaciones anteriores quedan guardadas con su versión.

La versión de `adult` solo cambia si cambia el texto de la declaración de mayoría de edad.

## 4. Google

- Cliente OAuth en Google Cloud con los callbacks de Supabase de dev y staging; el de producción se crea en el Paso 9.
- En cada proyecto de Supabase: el proveedor Google activado y `http://localhost:3000/**` (dev) o la URL del entorno en *Redirect URLs*.
- **Pantalla de autorización**: hoy Google muestra "to continue to `<proyecto>.supabase.co`", porque Supabase recibe la respuesta del login. Para producción hay que decidir en el Paso 9 entre un dominio propio para Supabase Auth (complemento de pago) o la verificación de marca en Google Cloud, que pide los textos legales definitivos publicados.
