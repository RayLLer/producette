-- Reporte "no coincide con las fotos" (N5, parte 3c; decisiones del 14 de diciembre de 2026 en
-- docs/alcance-fase-1.md). Reglas puras en lib/domain/listing-reports.ts. Solo escribe el
-- servidor (Drizzle, después de requireUser() o requireRole()).

create table public.listing_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete restrict,
  reporter_user_id uuid not null references public.accounts (id) on delete restrict,
  -- Qué no coincide, escrito por quien reporta (obligatorio).
  description text not null check (length(trim(description)) between 10 and 1000),
  -- open: espera al panel. dismissed: el panel lo descartó. paused: el panel pausó la publicación.
  status text not null default 'open' check (status in ('open', 'dismissed', 'paused')),
  resolution_reason text check (resolution_reason is null or length(trim(resolution_reason)) between 1 and 1000),
  resolved_by uuid references public.accounts (id) on delete restrict,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),

  check ((status = 'open') = (resolved_at is null)),
  check ((status = 'open') = (resolution_reason is null)),
  check ((status = 'open') = (resolved_by is null))
);

comment on table public.listing_reports is
  'Reportes "no coincide con las fotos". Quien reporta lee los suyos; el Host nunca los ve. Lo atiende el panel (admin y soporte).';

-- Uno abierto por persona y publicación.
create unique index listing_reports_open_idx on public.listing_reports (listing_id, reporter_user_id)
  where status = 'open';
create index listing_reports_listing_id_idx on public.listing_reports (listing_id);
create index listing_reports_reporter_user_id_idx on public.listing_reports (reporter_user_id);
create index listing_reports_status_idx on public.listing_reports (status, created_at);

alter table public.listing_reports enable row level security;

create policy "listing_reports: quien reporta lee los suyos"
  on public.listing_reports for select to authenticated
  using (reporter_user_id = (select auth.uid()));

-- Sin insert/update/delete para el navegador: crea y resuelve el servidor.
revoke all on table public.listing_reports from anon, authenticated;
grant select on table public.listing_reports to authenticated;


-- Pausa del panel: la publicación queda en 'paused', pero el Host no puede reanudarla con el botón
-- de siempre; vuelve cuando el panel aprueba su envío a revisión. El Host lee el motivo en su fila.
alter table public.listings
  add column panel_paused_at timestamptz,
  add column panel_pause_reason text check (panel_pause_reason is null or length(trim(panel_pause_reason)) between 1 and 1000),
  add constraint listings_panel_pause_check check ((panel_paused_at is null) = (panel_pause_reason is null)),
  add constraint listings_panel_pause_status_check check (panel_paused_at is null or status = 'paused');

comment on column public.listings.panel_paused_at is
  'Pausada por el panel por un reporte (con panel_pause_reason, que ve el Host). Se limpia al aprobarse su revisión.';
