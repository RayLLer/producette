-- Fotos de las publicaciones (N3, parte 3). Cada fila es una foto ya procesada por sharp en el
-- servidor (sin EXIF ni GPS): sus variantes viven en el bucket público listing-photos como
-- <listing_id>/<id>-<ancho>.webp (400, 800 y 1600). El original se subió al bucket privado
-- photo-uploads y se borró al procesarlo. La primera (position = 0) es la portada.
-- Reglas en lib/domain/photos.ts.

create table public.listing_photos (
  id uuid primary key,
  listing_id uuid not null references public.listings (id) on delete restrict,
  position integer not null check (position between 0 and 99),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  created_at timestamptz not null default now(),
  -- Reordenar intercambia posiciones dentro de una transacción.
  constraint listing_photos_position_key unique (listing_id, position) deferrable initially deferred
);

comment on table public.listing_photos is
  'Fotos procesadas (sin EXIF) de cada publicación; la de position 0 es la portada. Escribe solo el servidor.';

create index listing_photos_listing_id_idx on public.listing_photos (listing_id);

alter table public.listing_photos enable row level security;

create policy "listing_photos: de publicadas o propias"
  on public.listing_photos for select to anon, authenticated
  using (exists (
    select 1 from public.listings l
    where l.id = listing_id
      and (l.status = 'published' or l.host_user_id = (select auth.uid()))
  ));

revoke all on table public.listing_photos from anon, authenticated;
grant select on table public.listing_photos to anon, authenticated;
