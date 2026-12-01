-- Catálogo de publicaciones (decisión del 1 de diciembre de 2026): tipos de locación y de servicio,
-- y las opciones fijas de "servicios incluidos" y "equipo incluido". Las gestiona el rol admin
-- desde el panel (con motivo en audit_log). Desactivar no borra: las publicaciones que ya usan
-- un elemento lo conservan. La clave (key) no cambia nunca: la usan las URL y los filtros.
-- Reglas en lib/domain/catalog.ts.

create table public.listing_types (
  key text primary key check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(key) <= 40),
  kind text not null check (kind in ('location', 'service')),
  name_es text not null check (length(trim(name_es)) between 1 and 60),
  name_en text not null check (length(trim(name_en)) between 1 and 60),
  sort_order integer not null default 0 check (sort_order between 0 and 9999),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.listing_types is
  'Tipos de locación y de servicio. Los gestiona el admin desde el panel; desactivar no borra. Ver lib/domain/catalog.ts.';

create index listing_types_kind_idx on public.listing_types (kind, sort_order);

create trigger listing_types_set_updated_at
  before update on public.listing_types
  for each row execute function private.set_updated_at();

create table public.listing_features (
  key text primary key check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(key) <= 40),
  feature_group text not null check (feature_group in ('amenity', 'equipment')),
  applies_to text not null default 'both' check (applies_to in ('location', 'service', 'both')),
  name_es text not null check (length(trim(name_es)) between 1 and 60),
  name_en text not null check (length(trim(name_en)) between 1 and 60),
  sort_order integer not null default 0 check (sort_order between 0 and 9999),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.listing_features is
  'Opciones fijas de servicios incluidos (amenity) y equipo incluido (equipment). Las gestiona el admin; desactivar no borra.';

create index listing_features_group_idx on public.listing_features (feature_group, sort_order);

create trigger listing_features_set_updated_at
  before update on public.listing_features
  for each row execute function private.set_updated_at();

-- Contenido público e igual para todos (formulario del Host, filtros de Explorar, fichas).
-- Solo lectura desde el navegador; las escrituras las hace el servidor para el admin.
alter table public.listing_types enable row level security;
alter table public.listing_features enable row level security;

create policy "listing_types: lectura pública"
  on public.listing_types for select to anon, authenticated
  using (true);

create policy "listing_features: lectura pública"
  on public.listing_features for select to anon, authenticated
  using (true);

revoke all on table public.listing_types from anon, authenticated;
revoke all on table public.listing_features from anon, authenticated;
grant select on table public.listing_types to anon, authenticated;
grant select on table public.listing_features to anon, authenticated;

-- Lista inicial (decisión del 1 de diciembre). El admin la ajusta después desde el panel.
insert into public.listing_types (key, kind, name_es, name_en, sort_order) values
  ('loft-o-estudio', 'location', 'Loft o estudio', 'Loft or studio', 10),
  ('rooftop-o-terraza', 'location', 'Rooftop o terraza', 'Rooftop or terrace', 20),
  ('casa-o-villa', 'location', 'Casa o villa', 'House or villa', 30),
  ('patio-o-jardin', 'location', 'Patio o jardín', 'Patio or garden', 40),
  ('yate-o-embarcacion', 'location', 'Yate o embarcación', 'Yacht or boat', 50),
  ('local-comercial', 'location', 'Local comercial (restaurante, bar, tienda)', 'Commercial space (restaurant, bar, shop)', 60),
  ('galeria-o-salon-de-eventos', 'location', 'Galería o salón de eventos', 'Gallery or event venue', 70),
  ('oficina', 'location', 'Oficina', 'Office', 80),
  ('otra-locacion', 'location', 'Otro', 'Other', 999),
  ('catering', 'service', 'Catering', 'Catering', 10),
  ('limpieza', 'service', 'Limpieza', 'Cleaning', 20),
  ('seguridad', 'service', 'Seguridad', 'Security', 30),
  ('montaje-y-desmontaje-de-set', 'service', 'Montaje y desmontaje de set', 'Set build and strike', 40),
  ('drone-con-piloto', 'service', 'Drone con piloto', 'Drone with pilot', 50),
  ('alquiler-de-equipo', 'service', 'Alquiler de equipo (luces, sonido, mobiliario)', 'Equipment rental (lighting, sound, furniture)', 60),
  ('transporte', 'service', 'Transporte', 'Transportation', 70),
  ('otro-servicio', 'service', 'Otro', 'Other', 999);

-- Propuesta inicial de servicios incluidos y equipo, para revisar en el PR. Estacionamiento y
-- acceso de carga no están aquí: son campos fijos de la publicación (alcance 67).
insert into public.listing_features (key, feature_group, applies_to, name_es, name_en, sort_order) values
  ('wi-fi', 'amenity', 'location', 'Wi-Fi', 'Wi-Fi', 10),
  ('banos', 'amenity', 'location', 'Baños', 'Restrooms', 20),
  ('aire-acondicionado', 'amenity', 'location', 'Aire acondicionado', 'Air conditioning', 30),
  ('camerino', 'amenity', 'location', 'Camerino o vestidor', 'Dressing room', 40),
  ('cocina', 'amenity', 'location', 'Cocina', 'Kitchen', 50),
  ('luz-natural', 'amenity', 'location', 'Luz natural', 'Natural light', 60),
  ('ascensor', 'amenity', 'location', 'Ascensor', 'Elevator', 70),
  ('acceso-silla-de-ruedas', 'amenity', 'location', 'Acceso para silla de ruedas', 'Wheelchair access', 80),
  ('piscina', 'amenity', 'location', 'Piscina', 'Pool', 90),
  ('electricidad-alta-capacidad', 'amenity', 'location', 'Electricidad de alta capacidad', 'High-capacity power', 100),
  ('montaje-incluido', 'amenity', 'service', 'Montaje incluido', 'Setup included', 110),
  ('personal-de-servicio', 'amenity', 'service', 'Personal de servicio', 'Service staff', 120),
  ('seguro-incluido', 'amenity', 'service', 'Seguro incluido', 'Insurance included', 130),
  ('permisos-incluidos', 'amenity', 'service', 'Permisos incluidos', 'Permits included', 140),
  ('luces', 'equipment', 'both', 'Luces', 'Lighting', 10),
  ('ciclorama', 'equipment', 'location', 'Ciclorama', 'Cyclorama', 20),
  ('sonido', 'equipment', 'both', 'Sonido', 'Sound system', 30),
  ('mesas', 'equipment', 'both', 'Mesas', 'Tables', 40),
  ('sillas', 'equipment', 'both', 'Sillas', 'Chairs', 50),
  ('fondos', 'equipment', 'both', 'Fondos', 'Backdrops', 60),
  ('generador', 'equipment', 'both', 'Generador', 'Generator', 70),
  ('proyector-o-pantalla', 'equipment', 'both', 'Proyector o pantalla', 'Projector or screen', 80),
  ('bar', 'equipment', 'location', 'Barra de bar', 'Bar counter', 90);
