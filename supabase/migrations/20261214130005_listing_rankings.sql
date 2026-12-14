-- Ranking de publicaciones (N5; alcance 79–88 y decisiones del 14 de diciembre de 2026 en la
-- sección 5). Orden por defecto de Explorar y de las páginas por categoría. El proceso nocturno
-- rank-listings lo recalcula con lib/domain/ranking.ts; la aprobación de una publicación nueva
-- también lo calcula, para que el bono de los primeros 30 días se vea desde el primer día.
--
-- Tabla interna: sin grants al navegador. El puntaje y su desglose dejan ver cancelaciones y
-- no presentaciones del Host; Explorar ordena en el servidor y solo muestra el resultado.
-- Es un dato derivado que se regenera cada noche: se borra con su publicación (cascade desde
-- listings, nunca desde usuarios).

create table public.listing_rankings (
  listing_id uuid primary key references public.listings (id) on delete cascade,
  score numeric(8, 2) not null,
  components jsonb not null,
  computed_at timestamptz not null default now()
);

comment on table public.listing_rankings is
  'Puntaje de ranking por publicación (negativo a 100) y su desglose. Lo escribe el servidor; ver lib/domain/ranking.ts.';

create index listing_rankings_score_idx on public.listing_rankings (score desc);
create index listing_rankings_computed_at_idx on public.listing_rankings (computed_at);

alter table public.listing_rankings enable row level security;
revoke all on table public.listing_rankings from anon, authenticated;
