-- Edición de publicaciones publicadas (N3, parte 4b; decisiones del 13 de diciembre de 2026).
-- Los cambios que pasan por revisión (textos, zona y dirección de una locación, zonas de un
-- servicio) esperan en un "cambio pendiente" mientras sigue visible la versión aprobada. Las
-- fotos nuevas de una publicación publicada esperan con approved = false. Reglas en
-- lib/domain/listing-revisions.ts. Escribe solo el servidor.

create table public.listing_revisions (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'in_review', 'approved', 'discarded')),

  primary_locale text not null check (primary_locale in ('es', 'en')),
  title_es text check (length(title_es) <= 80),
  title_en text check (length(title_en) <= 80),
  description_es text check (length(description_es) <= 4000),
  description_en text check (length(description_en) <= 4000),

  -- Locación: zona y punto exacto nuevos (el centro aproximado se calcula una vez, al mover el
  -- punto, y pasa a la publicación al aprobarse). Servicio: zonas que cubre o toda Miami.
  zone_key text references public.listing_zones (key) on delete restrict,
  address text check (address is null or length(trim(address)) between 5 and 300),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  approx_lat double precision check (approx_lat between -90 and 90),
  approx_lng double precision check (approx_lng between -180 and 180),
  covers_all_miami boolean not null default false,
  service_zones text[] not null default '{}',

  rejection_reason text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  check ((primary_locale = 'es' and title_es is not null) or (primary_locale = 'en' and title_en is not null)),
  check ((lat is null) = (lng is null)),
  check ((approx_lat is null) = (approx_lng is null))
);

comment on table public.listing_revisions is
  'Cambio pendiente de una publicación publicada (textos y ubicación) hasta que el panel lo aprueba. La dirección nueva solo la lee su Host.';

-- Un solo cambio abierto por publicación.
create unique index listing_revisions_open_idx on public.listing_revisions (listing_id)
  where status in ('draft', 'in_review');
create index listing_revisions_listing_id_idx on public.listing_revisions (listing_id);
create index listing_revisions_status_idx on public.listing_revisions (status);

create trigger listing_revisions_set_updated_at
  before update on public.listing_revisions
  for each row execute function private.set_updated_at();

alter table public.listing_revisions enable row level security;

create policy "listing_revisions: solo su Host"
  on public.listing_revisions for select to authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id and l.host_user_id = (select auth.uid())
  ));

revoke all on table public.listing_revisions from anon, authenticated;
grant select on table public.listing_revisions to authenticated;


-- Fotos: las nuevas de una publicación publicada esperan la aprobación del panel.
alter table public.listing_photos
  add column approved boolean not null default true;

comment on column public.listing_photos.approved is
  'false = foto nueva de una publicación publicada, esperando revisión; no se muestra al público.';

drop policy "listing_photos: de publicadas o propias" on public.listing_photos;

create policy "listing_photos: aprobadas de publicadas"
  on public.listing_photos for select to anon, authenticated
  using (
    approved
    and exists (select 1 from public.listings l where l.id = listing_id and l.status = 'published')
  );

create policy "listing_photos: su Host ve todas"
  on public.listing_photos for select to authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id and l.host_user_id = (select auth.uid())
  ));
