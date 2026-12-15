-- Solicitudes de reserva (N6 parte 1; alcance 31 y 89; decisiones del 15 de diciembre de 2026 en la
-- sección 5; docs/solicitudes.md). Reglas puras en lib/domain/booking-requests.ts.
-- Las escrituras las hace el servidor (Drizzle) después de requireUser(): el navegador solo lee
-- lo suyo. Sin ON DELETE CASCADE: una cuenta se anonimiza, nunca se borra.

-- Tipos de producción de una solicitud. Se gestionan como el catálogo (admin, con motivo en
-- audit_log; desactivar no borra: las solicitudes que ya lo usan lo conservan).
create table public.production_types (
  key text primary key check (key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(key) <= 40),
  name_es text not null check (length(trim(name_es)) between 1 and 60),
  name_en text not null check (length(trim(name_en)) between 1 and 60),
  sort_order integer not null default 0 check (sort_order between 0 and 9999),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.production_types is
  'Tipos de producción de una solicitud. Los gestiona el admin desde el panel; desactivar no borra.';

create trigger production_types_set_updated_at
  before update on public.production_types
  for each row execute function private.set_updated_at();

alter table public.production_types enable row level security;
create policy "production_types: lectura pública"
  on public.production_types for select to anon, authenticated
  using (true);
revoke all on table public.production_types from anon, authenticated;
grant select on table public.production_types to anon, authenticated;

-- Lista inicial (decisión del 15 de diciembre). El admin la ajusta después desde el panel.
insert into public.production_types (key, name_es, name_en, sort_order) values
  ('fotografia', 'Fotografía', 'Photography', 10),
  ('comercial-o-publicidad', 'Comercial o publicidad', 'Commercial or advertising', 20),
  ('cine-o-cortometraje', 'Cine o cortometraje', 'Film or short film', 30),
  ('videoclip', 'Videoclip', 'Music video', 40),
  ('contenido-para-redes', 'Contenido para redes', 'Social media content', 50),
  ('television-o-serie', 'Televisión o serie', 'TV or series', 60),
  ('evento-o-activacion-de-marca', 'Evento o activación de marca', 'Event or brand activation', 70),
  ('entrevista-o-podcast', 'Entrevista o podcast', 'Interview or podcast', 80),
  ('otro', 'Otro', 'Other', 999);

-- Conversación de una pareja Cliente–Host (decisión del 15 de diciembre): una sola, aunque el
-- Host tenga varias publicaciones. Las solicitudes y, desde la N7, las cotizaciones cuelgan de
-- ella; los mensajes llegan en la parte 2 de la N6.
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  client_user_id uuid not null references public.accounts(id) on delete restrict,
  host_user_id uuid not null references public.accounts(id) on delete restrict,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint conversations_pair_key unique (client_user_id, host_user_id),
  constraint conversations_two_people_check check (client_user_id <> host_user_id)
);

comment on table public.conversations is
  'Una por pareja Cliente–Host. La crea el servidor con la primera solicitud o el primer mensaje.';

-- client_user_id ya está cubierto por la restricción única (primera columna).
create index conversations_host_user_id_idx on public.conversations (host_user_id, last_activity_at desc);

alter table public.conversations enable row level security;
create policy "conversations: las dos personas la leen"
  on public.conversations for select to authenticated
  using (client_user_id = (select auth.uid()) or host_user_id = (select auth.uid()));
revoke all on table public.conversations from anon, authenticated;
grant select on table public.conversations to authenticated;

-- Solicitud de reserva: fecha, horario, personas y tipo de producción.
--   open      enviada; el Host tiene hasta response_due_at para responder (responded_at)
--   declined  el Host la declinó
--   withdrawn el Cliente la retiró
--   expired   venció: sin respuesta a tiempo (no_response), llegó su fecha (date_passed) o, desde
--             la N8, un contrato tomó ese horario (slot_taken)
--   quoted    se convirtió en cotización (N7)
create table public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete restrict,
  listing_id uuid not null references public.listings(id) on delete restrict,
  client_user_id uuid not null references public.accounts(id) on delete restrict,
  host_user_id uuid not null references public.accounts(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  people integer not null check (people between 1 and 999),
  production_type_key text not null references public.production_types(key) on delete restrict,
  status text not null default 'open'
    check (status in ('open', 'declined', 'withdrawn', 'expired', 'quoted')),
  response_due_at timestamptz not null,
  responded_at timestamptz,
  expired_reason text check (expired_reason in ('no_response', 'date_passed', 'slot_taken')),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint booking_requests_range_check
    check (ends_at > starts_at and ends_at - starts_at <= interval '24 hours'),
  constraint booking_requests_two_people_check check (client_user_id <> host_user_id),
  constraint booking_requests_closed_check check ((status = 'open') = (closed_at is null)),
  constraint booking_requests_expired_check check ((status = 'expired') = (expired_reason is not null))
);

comment on table public.booking_requests is
  'Solicitudes de reserva. Las escribe solo el servidor; el plazo de respuesta sale de lib/domain/deadlines.ts.';

-- Una solicitud abierta por Cliente y publicación (decisión del 15 de diciembre).
create unique index booking_requests_open_idx
  on public.booking_requests (listing_id, client_user_id) where status = 'open';
create index booking_requests_client_user_id_idx on public.booking_requests (client_user_id, created_at desc);
create index booking_requests_host_user_id_idx on public.booking_requests (host_user_id, created_at desc);
create index booking_requests_conversation_id_idx on public.booking_requests (conversation_id);
create index booking_requests_production_type_key_idx on public.booking_requests (production_type_key);
-- Proceso de vencimiento (sweep): abiertas sin respuesta por su plazo, y abiertas por su fecha.
create index booking_requests_due_idx
  on public.booking_requests (response_due_at) where status = 'open' and responded_at is null;
create index booking_requests_open_starts_idx
  on public.booking_requests (starts_at) where status = 'open';

alter table public.booking_requests enable row level security;
create policy "booking_requests: Cliente y Host la leen"
  on public.booking_requests for select to authenticated
  using (client_user_id = (select auth.uid()) or host_user_id = (select auth.uid()));
revoke all on table public.booking_requests from anon, authenticated;
grant select on table public.booking_requests to authenticated;
