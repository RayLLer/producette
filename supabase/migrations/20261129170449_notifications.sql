-- Centro de notificaciones (alcance 176-178; docs/notificaciones.md).
-- Cada fila guarda el tipo y sus parámetros, no un texto: el texto sale de messages/*.json en
-- el idioma de quien la lee. El enlace es una ruta interna sin idioma.
-- Solo el servidor crea, lee y marca como leídas (lib/server/notifications.ts, siempre filtrando
-- por la persona): sin grants al navegador. Cuando haga falta tiempo real se usará broadcast
-- en un canal privado, como pide CLAUDE.md.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.accounts (id) on delete restrict,
  kind text not null check (length(kind) between 1 and 60),
  params jsonb not null default '{}'::jsonb,
  link text check (link like '/%' and length(link) <= 300),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

comment on column public.notifications.params is
  'Datos para el texto del aviso (ids, nombres de publicaciones, fechas). Sin secretos ni montos internos.';

create index notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

alter table public.notifications enable row level security;
revoke all on table public.notifications from anon, authenticated;
