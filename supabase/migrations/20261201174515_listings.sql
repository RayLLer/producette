-- Publicaciones (N3; alcance 64-74 y decisiones del 1 de diciembre de 2026 en la sección 5).
-- Reglas puras en lib/domain/listings.ts. Las escrituras las hace el servidor (Drizzle) después
-- de requireUser(): el navegador solo lee lo publicado y lo suyo.

-- Zonas de Miami (adelantado de la N5): barrio de una locación y cobertura de un servicio.
-- Se gestionan como el catálogo (admin, con motivo en audit_log; desactivar no borra).
create table public.listing_zones (
  key text primary key check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(key) <= 40),
  name_es text not null check (length(trim(name_es)) between 1 and 60),
  name_en text not null check (length(trim(name_en)) between 1 and 60),
  sort_order integer not null default 0 check (sort_order between 0 and 9999),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger listing_zones_set_updated_at
  before update on public.listing_zones
  for each row execute function private.set_updated_at();

alter table public.listing_zones enable row level security;
create policy "listing_zones: lectura pública"
  on public.listing_zones for select to anon, authenticated
  using (true);
revoke all on table public.listing_zones from anon, authenticated;
grant select on table public.listing_zones to anon, authenticated;

insert into public.listing_zones (key, name_es, name_en, sort_order) values
  ('wynwood', 'Wynwood', 'Wynwood', 10),
  ('brickell', 'Brickell', 'Brickell', 20),
  ('downtown', 'Downtown', 'Downtown', 30),
  ('midtown', 'Midtown', 'Midtown', 40),
  ('design-district', 'Design District', 'Design District', 50),
  ('little-haiti', 'Little Haiti', 'Little Haiti', 60),
  ('little-havana', 'Little Havana', 'Little Havana', 70),
  ('south-beach', 'South Beach', 'South Beach', 80),
  ('miami-beach', 'Miami Beach', 'Miami Beach', 90),
  ('biscayne', 'Biscayne', 'Biscayne', 100),
  ('key-biscayne', 'Key Biscayne', 'Key Biscayne', 110),
  ('coconut-grove', 'Coconut Grove', 'Coconut Grove', 120),
  ('coral-gables', 'Coral Gables', 'Coral Gables', 130),
  ('north-miami', 'North Miami', 'North Miami', 140),
  ('doral', 'Doral', 'Doral', 150);


create table public.listings (
  id uuid primary key default gen_random_uuid(),
  host_user_id uuid not null references public.accounts (id) on delete restrict,
  kind text not null check (kind in ('location', 'service')),
  type_key text not null references public.listing_types (key) on delete restrict,
  status text not null default 'draft'
    check (status in ('draft', 'in_review', 'published', 'paused', 'rejected')),

  -- Textos bilingües: el idioma principal es obligatorio; el otro, opcional (alcance 71).
  primary_locale text not null check (primary_locale in ('es', 'en')),
  title_es text check (length(title_es) <= 80),
  title_en text check (length(title_en) <= 80),
  description_es text check (length(description_es) <= 4000),
  description_en text check (length(description_en) <= 4000),
  rules_es text check (length(rules_es) <= 2000),
  rules_en text check (length(rules_en) <= 2000),
  extras_es text check (length(extras_es) <= 500),            -- incluidos fuera de la lista
  extras_en text check (length(extras_en) <= 500),
  parking_es text check (length(parking_es) <= 200),
  parking_en text check (length(parking_en) <= 200),
  loading_access_es text check (length(loading_access_es) <= 200),
  loading_access_en text check (length(loading_access_en) <= 200),

  -- Precio por hora con mínimo de horas, día opcional, hora extra y limpieza (centavos).
  hourly_price_cents integer check (hourly_price_cents > 0),
  min_hours integer check (min_hours between 1 and 24),
  daily_price_cents integer check (daily_price_cents > 0),
  overtime_hourly_cents integer check (overtime_hourly_cents > 0),
  cleaning_fee_cents integer check (cleaning_fee_cents >= 0),

  capacity integer check (capacity between 1 and 5000),
  instant_book boolean not null default false,
  has_filming_permits boolean not null default false,
  requires_coi boolean not null default false,

  -- Locación: su zona (barrio de la ficha) y el centro del área aproximada, calculado una sola
  -- vez con approximateAreaCenter al guardar el punto exacto (docs/mapa.md). Servicio: zonas
  -- en listing_service_zones o toda Miami.
  zone_key text references public.listing_zones (key) on delete restrict,
  approx_lat double precision check (approx_lat between -90 and 90),
  approx_lng double precision check (approx_lng between -180 and 180),
  covers_all_miami boolean not null default false,

  -- Declaración obligatoria de propiedad o autorización (alcance 69), al enviar a revisión.
  ownership_declared_at timestamptz,

  submitted_at timestamptz,
  published_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  check ((primary_locale = 'es' and title_es is not null) or (primary_locale = 'en' and title_en is not null)),
  check ((approx_lat is null) = (approx_lng is null)),
  check (kind = 'location' or (zone_key is null and approx_lat is null and capacity is null and cleaning_fee_cents is null)),
  check (kind = 'service' or covers_all_miami = false)
);

comment on table public.listings is
  'Publicaciones de locaciones y servicios. El navegador lee las publicadas y las propias; escribe el servidor. Ver lib/domain/listings.ts.';

create index listings_host_user_id_idx on public.listings (host_user_id);
create index listings_status_kind_idx on public.listings (status, kind);
create index listings_type_key_idx on public.listings (type_key);
create index listings_zone_key_idx on public.listings (zone_key);

create trigger listings_set_updated_at
  before update on public.listings
  for each row execute function private.set_updated_at();

alter table public.listings enable row level security;

create policy "listings: lectura pública de publicadas"
  on public.listings for select to anon, authenticated
  using (status = 'published');

create policy "listings: el Host lee las suyas"
  on public.listings for select to authenticated
  using (host_user_id = (select auth.uid()));

revoke all on table public.listings from anon, authenticated;
grant select on table public.listings to anon, authenticated;


-- Dirección y punto exactos: tabla aparte, legible solo por su Host (y por el cliente después
-- del pago, cuando exista el contrato en N8). Nunca llegan al navegador de nadie más.
create table public.listing_locations (
  listing_id uuid primary key references public.listings (id) on delete restrict,
  address text not null check (length(trim(address)) between 5 and 300),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger listing_locations_set_updated_at
  before update on public.listing_locations
  for each row execute function private.set_updated_at();

alter table public.listing_locations enable row level security;

create policy "listing_locations: solo su Host"
  on public.listing_locations for select to authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id and l.host_user_id = (select auth.uid())
  ));

revoke all on table public.listing_locations from anon, authenticated;
grant select on table public.listing_locations to authenticated;


-- Zonas que cubre un servicio.
create table public.listing_service_zones (
  listing_id uuid not null references public.listings (id) on delete restrict,
  zone_key text not null references public.listing_zones (key) on delete restrict,
  primary key (listing_id, zone_key)
);

create index listing_service_zones_zone_key_idx on public.listing_service_zones (zone_key);

alter table public.listing_service_zones enable row level security;

create policy "listing_service_zones: de publicadas o propias"
  on public.listing_service_zones for select to anon, authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id
      and (l.status = 'published' or l.host_user_id = (select auth.uid()))
  ));

revoke all on table public.listing_service_zones from anon, authenticated;
grant select on table public.listing_service_zones to anon, authenticated;


-- Servicios incluidos y equipo elegidos de la lista fija del catálogo.
create table public.listing_feature_links (
  listing_id uuid not null references public.listings (id) on delete restrict,
  feature_key text not null references public.listing_features (key) on delete restrict,
  primary key (listing_id, feature_key)
);

create index listing_feature_links_feature_key_idx on public.listing_feature_links (feature_key);

alter table public.listing_feature_links enable row level security;

create policy "listing_feature_links: de publicadas o propias"
  on public.listing_feature_links for select to anon, authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id
      and (l.status = 'published' or l.host_user_id = (select auth.uid()))
  ));

revoke all on table public.listing_feature_links from anon, authenticated;
grant select on table public.listing_feature_links to anon, authenticated;
