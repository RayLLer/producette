# tests/e2e

Tests de Playwright. Corren en tu máquina, no en el CI, para no gastar minutos de GitHub Actions.

## Qué correr

| Cuándo | Comando |
| --- | --- |
| En cada PR que toca la interfaz | `npm run test:e2e:pr` |
| Ver qué elegiría, sin correr nada | `npm run test:e2e:pr -- --dry-run` |
| Suite completa: lo pide el script, antes de desplegar a staging, en la N13 o cuando la persona lo pida | `npm run test:e2e` |
| Un spec mientras lo escribes | `npx playwright test tests/e2e/listings.test.ts` |

Opciones de los dos scripts:
- `--no-build` reutiliza la última compilación;
- `--dev` usa `npm run dev`, más lento, para iterar sobre un test;
- `--files=a,b` simula qué archivos cambiaron, para revisar la selección.

## Cómo elige `test:e2e:pr` (`scripts/e2e.mjs`)

1. Compara la rama con `main` (desde la base común) y suma los cambios sin commit y los archivos nuevos.
2. **Corre la suite completa** si se tocó algo compartido: `proxy.ts`, los layouts, `components/site/` o `components/ui/`, `i18n/`, la sesión (`lib/supabase/`, `lib/server/auth.ts`, `lib/server/onboarding.ts`), la configuración, `package.json`, el seed o estos tests de base.
3. Si no, corre:
   - `smoke.test.ts`, siempre;
   - el spec de cada pantalla o módulo tocado, según la tabla `RULES` del script;
   - cada spec modificado;
   - `responsive.test.ts`, si cambió algo de `app/`, `components/` o `messages/`.

Al crear una pantalla nueva, añade su regla en `RULES` y su ruta en `responsive.test.ts`.

## Cómo están armados

- **Contra la app compilada** (`next build` + `next start`, en el puerto 3000, el que permite el token de Mapbox): las páginas responden sin compilar al vuelo. Antes de correrlos, cierra `npm run dev`: Playwright no usa un puerto ocupado.
- **Un login por usuario**: `auth.setup.ts` inicia sesión una vez con cada usuario del seed y guarda la sesión en `.auth/` (en `.gitignore`). Los tests la usan con `test.use({ storageState: authFile('host1') })`.
- **Hosts verificados**: `hosts.setup.ts` deja host1 y fundador1 con la identidad verificada durante toda la corrida y `hosts.teardown.ts` les devuelve el valor del seed. Ningún spec la cambia por su cuenta: con dos workers, uno la devolvía mientras otro todavía la necesitaba.
  - Solo pasan por el formulario de login los tests del login y los que cierran sesión: cerrar sesión invalida esa sesión, y las guardadas tienen que seguir sirviendo.
- **Escritorio para los recorridos, teléfono para el diseño**:
  - El proyecto `escritorio` corre todos los specs.
  - El proyecto `telefono` corre solo `responsive.test.ts`. Ese spec recorre cada pantalla al ancho del teléfono, de tablet (768 px) y de escritorio (1280 px), y comprueba que se ve y que nunca se desplaza de lado. También prueba los controles que solo existen en el teléfono.
- **Datos**: usuarios del seed (`npm run seed`), nunca personas reales. Lo que un test crea lo borra al terminar.
- Las reglas y los permisos se prueban en Vitest y `test:rls`, no aquí. Un e2e comprueba que la pantalla funciona de punta a punta.

| Spec | Qué cubre |
| --- | --- |
| `smoke` | Web pública en los dos idiomas, login y la portada de cada tipo de cuenta |
| `responsive` | Diseño de cada pantalla en teléfono, tablet y escritorio |
| `homepage`, `site-nav` | Idiomas, SEO, barra, calculadora, cerrar sesión |
| `account-pages`, `onboarding` | Login, registro, recuperación, páginas legales |
| `account`, `identity`, `notifications` | Mi cuenta, verificación de identidad, campana |
| `host`, `referral`, `listings` | Panel del Host, Mi perfil de Host, enlace propio, Mis publicaciones |
| `admin` | Panel de administración y catálogo |
| `map`, `internal-endpoints` | Mapa de Mapbox, rutas internas protegidas |
| `public-listing` | Ficha pública y Explorar, sin sesión: URL legible, tarifas, horas libres, idioma original, 404 de borradores, búsqueda, filtros y fecha, páginas de categoría (URLs, redirecciones, enlace desde la ficha), vista de mapa y perfil público del Host. Revisa su propio diseño en teléfono, tablet y escritorio, porque necesita una publicación de fundador1 con identidad verificada |
