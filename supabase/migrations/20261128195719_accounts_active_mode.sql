-- Modo activo de la cuenta (alcance 57 y 415): define el menú de cuenta. Se guarda en el
-- servidor para que se conserve entre navegadores y dispositivos (CLAUDE.md → Interfaz).
-- Solo lo cambia una acción del servidor, que exige perfil Host para el modo 'host'.
-- authenticated ya puede leer su propia fila de accounts; no recibe permiso de escritura.

alter table public.accounts
  add column active_mode text not null default 'client'
    check (active_mode in ('client', 'host'));

comment on column public.accounts.active_mode is
  'Modo Cliente o Modo Host que la persona eligió en la barra superior.';
