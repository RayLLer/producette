# app/admin

Panel de administración en español, sin idioma en la URL. Roles: admin, soporte, finanzas.

- `layout.tsx` deja entrar solo a usuarios activos de `panel_users`; a los demás les muestra "No tienes acceso al panel". El proxy manda al login a quien no tiene sesión.
- Cada página y cada Server Action vuelve a exigir `requireRole()` con sus propios roles.
- Toda acción sobre dinero o cuentas, y toda edición del catálogo, pide motivo y escribe `audit_log` en la misma transacción.
- Textos en `messages/*.json` → `Admin`.

Secciones: Inicio, Revisión de publicaciones (`docs/publicaciones.md` → Revisión: Admin y Soporte deciden, Finanzas solo ve) y Catálogo (`docs/catalogo.md`).
