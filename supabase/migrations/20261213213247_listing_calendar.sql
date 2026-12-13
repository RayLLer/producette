-- Calendario por horas (N4; CLAUDE.md → Calendario; decisiones del 13 de diciembre de 2026).
-- Horario semanal por publicación en hora de Miami, en tramos de 30 minutos (un tramo puede
-- cruzar la medianoche), margen entre reservas por publicación y los bloqueos: los manuales del
-- Host y las reservas, que nunca se superponen. Reglas en lib/domain/availability.ts.

-- Margen entre reservas: de 0 a 8 horas en tramos de 30 minutos. Por defecto 1 hora en
-- locaciones y 0 en servicios (las publicaciones que ya existen toman ese valor).
alter table public.listings
  add column buffer_minutes integer not null default 0
    check (buffer_minutes between 0 and 480 and buffer_minutes % 30 = 0);

comment on column public.listings.buffer_minutes is
  'Tiempo libre después de cada reserva (limpieza, montaje, traslado). Se copia a cada reserva al bloquearla.';

update public.listings set buffer_minutes = 60 where kind = 'location';


-- Horario semanal: tramos por día (1 = lunes … 7 = domingo), en minutos desde la medianoche
-- local. La duración puede pasar de la medianoche (por ejemplo, viernes 18:00 durante 8 horas).
create table public.listing_weekly_hours (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete restrict,
  weekday smallint not null check (weekday between 1 and 7),
  start_minute integer not null check (start_minute between 0 and 1410 and start_minute % 30 = 0),
  duration_minutes integer not null check (duration_minutes between 30 and 1440 and duration_minutes % 30 = 0),
  created_at timestamptz not null default now()
);

comment on table public.listing_weekly_hours is
  'Horario semanal de una publicación en hora de Miami. Los tramos no se pisan (lo valida el servidor).';

create index listing_weekly_hours_listing_id_idx on public.listing_weekly_hours (listing_id);

alter table public.listing_weekly_hours enable row level security;

create policy "listing_weekly_hours: de publicadas o propias"
  on public.listing_weekly_hours for select to anon, authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id
      and (l.status = 'published' or l.host_user_id = (select auth.uid()))
  ));

revoke all on table public.listing_weekly_hours from anon, authenticated;
grant select on table public.listing_weekly_hours to anon, authenticated;


-- Bloqueos del calendario. manual = el Host bloquea horas; booking = una reserva con contrato
-- (N8), que bloquea sus horas más el margen de la publicación (blocked_until). Dos reservas de
-- la misma publicación nunca se superponen, margen incluido: lo garantiza la base de datos.
create table public.listing_calendar_blocks (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete restrict,
  kind text not null check (kind in ('manual', 'booking')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  blocked_until timestamptz not null,
  blocked tstzrange generated always as (tstzrange(starts_at, blocked_until, '[)')) stored,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at),
  check (blocked_until >= ends_at),
  check (kind = 'booking' or blocked_until = ends_at),
  constraint listing_calendar_blocks_no_overlap
    exclude using gist (listing_id with =, blocked with &&) where (kind = 'booking')
);

comment on table public.listing_calendar_blocks is
  'Horas bloqueadas de una publicación: manuales del Host y reservas (con su margen). Las reservas no se superponen (restricción de exclusión).';

create index listing_calendar_blocks_listing_id_idx on public.listing_calendar_blocks (listing_id);
create index listing_calendar_blocks_blocked_idx on public.listing_calendar_blocks using gist (blocked);

alter table public.listing_calendar_blocks enable row level security;

-- Solo su Host lee el detalle; los clientes ven la disponibilidad que calcula el servidor.
create policy "listing_calendar_blocks: solo su Host"
  on public.listing_calendar_blocks for select to authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id and l.host_user_id = (select auth.uid())
  ));

revoke all on table public.listing_calendar_blocks from anon, authenticated;
grant select on table public.listing_calendar_blocks to authenticated;
