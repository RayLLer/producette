-- Contratos (N8 parte 8a; decisiones del 28 de diciembre de 2026 en la sección 5 del alcance;
-- docs/contratos.md). Reglas puras en lib/domain/contracts.ts.
--
-- El contrato nace de una cotización aceptada (o de una contraoferta aceptada, o de una Reserva
-- Inmediata) en la misma transacción que la aceptación: ahí se bloquea el horario. El PDF se
-- genera justo después y se guarda inmutable en el bucket privado contracts, con su SHA-256.
-- Firma primero el Host (12 h); después el Cliente firma y paga (8b) antes de las 24 h. Si vence,
-- se libera el horario. Solo el servidor escribe estas tablas: el navegador no tiene grants de
-- escritura. Contratos y firmas se conservan 7 años: sin cascada desde las cuentas.


-- Consentimiento del Host para la Reserva Inmediata: al activarla acepta la plantilla del
-- contrato y que su firma se registre sola en cada contrato de Reserva Inmediata. Una fila por
-- versión de la plantilla: si la plantilla cambia, vuelve a aceptar.
create table public.instant_book_consents (
  id uuid primary key default gen_random_uuid(),
  host_user_id uuid not null references public.accounts (id) on delete restrict,
  template_version text not null check (char_length(template_version) between 1 and 64),
  signed_name text not null check (char_length(signed_name) between 1 and 120),
  accepted_at timestamptz not null default now(),
  ip inet,
  user_agent text check (char_length(user_agent) <= 500),
  unique (host_user_id, template_version)
);

comment on table public.instant_book_consents is
  'Aceptación anticipada de la plantilla del contrato por el Host, para firmar solo los contratos de Reserva Inmediata.';

alter table public.instant_book_consents enable row level security;

create policy "instant_book_consents: el Host lee los suyos"
  on public.instant_book_consents for select to authenticated
  using (host_user_id = (select auth.uid()));

revoke all on table public.instant_book_consents from anon, authenticated;
grant select (id, host_user_id, template_version, signed_name, accepted_at) on table public.instant_book_consents to authenticated;


create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  -- La versión aceptada: la cotización o la contraoferta. Un contrato por versión.
  quote_id uuid not null unique references public.quotes (id) on delete restrict,
  conversation_id uuid not null references public.conversations (id) on delete restrict,
  listing_id uuid not null references public.listings (id) on delete restrict,
  client_user_id uuid not null references public.accounts (id) on delete restrict,
  host_user_id uuid not null references public.accounts (id) on delete restrict,
  -- Base mínima de Fase 2 (CLAUDE.md): siempre nulo en Fase 1.
  project_id uuid,
  status text not null default 'awaiting_host'
    check (status in ('awaiting_host', 'awaiting_client', 'awaiting_payment', 'paid', 'expired')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- El margen de la publicación se guarda en el contrato: cambiarlo no mueve esta reserva.
  buffer_minutes integer not null check (buffer_minutes between 0 and 480),
  blocked_until timestamptz not null,
  -- El bloqueo del calendario mientras el contrato vive; al vencer se borra el bloqueo.
  calendar_block_id uuid unique references public.listing_calendar_blocks (id) on delete set null,
  language text not null check (language in ('es', 'en', 'bilingual')),
  template_version text not null check (char_length(template_version) between 1 and 64),
  -- Reserva Inmediata: el consentimiento con el que se registra sola la firma del Host.
  instant_consent_id uuid references public.instant_book_consents (id) on delete restrict,
  storage_path text,
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  pdf_generated_at timestamptz,
  host_sign_due_at timestamptz not null,
  expires_at timestamptz not null,
  host_signed_at timestamptz,
  client_signed_at timestamptz,
  paid_at timestamptz,
  expired_at timestamptz,
  created_at timestamptz not null default now(),
  check (starts_at < ends_at),
  check (blocked_until >= ends_at),
  check (host_sign_due_at <= expires_at),
  -- El PDF existe entero o no existe: ruta, hash y fecha juntos.
  check ((storage_path is null) = (sha256 is null) and (sha256 is null) = (pdf_generated_at is null)),
  check ((status = 'paid') = (paid_at is not null)),
  check ((status = 'expired') = (expired_at is not null)),
  check (status not in ('awaiting_client', 'awaiting_payment', 'paid') or host_signed_at is not null),
  check (status not in ('awaiting_payment', 'paid') or client_signed_at is not null),
  -- Nadie firma un documento que todavía no existe.
  check (host_signed_at is null or sha256 is not null)
);

comment on table public.contracts is
  'Contrato entre Cliente y Host desde la cotización aceptada (N8). PDF inmutable con SHA-256; lo escribe solo el servidor.';

create index contracts_client_user_id_idx on public.contracts (client_user_id);
create index contracts_host_user_id_idx on public.contracts (host_user_id);
create index contracts_conversation_id_idx on public.contracts (conversation_id);
create index contracts_listing_id_idx on public.contracts (listing_id);
-- Para sweep: los abiertos por vencer, y los que esperan su PDF.
create index contracts_open_due_idx on public.contracts (expires_at)
  where status in ('awaiting_host', 'awaiting_client', 'awaiting_payment');
create index contracts_host_sign_due_idx on public.contracts (host_sign_due_at)
  where status = 'awaiting_host';
create index contracts_pending_pdf_idx on public.contracts (created_at)
  where sha256 is null;

alter table public.contracts enable row level security;

create policy "contracts: las dos partes leen el suyo"
  on public.contracts for select to authenticated
  using (client_user_id = (select auth.uid()) or host_user_id = (select auth.uid()));

-- Por columnas: el Cliente no ve como tal el margen ni el bloqueo del calendario del Host.
revoke all on table public.contracts from anon, authenticated;
grant select (
  id, quote_id, conversation_id, listing_id, client_user_id, host_user_id, project_id, status,
  starts_at, ends_at, language, template_version, sha256, pdf_generated_at, host_sign_due_at,
  expires_at, host_signed_at, client_signed_at, paid_at, expired_at, created_at
) on table public.contracts to authenticated;


-- Firmas: "Firmar y aceptar" registra nombre, fecha y hora, IP, la verificación de identidad y el
-- hash del PDF (alcance 133). Es evidencia ante Stripe: ninguna de las partes la lee directo (la
-- IP de una no la ve la otra); el servidor muestra quién firmó y cuándo.
create table public.contract_signatures (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references public.contracts (id) on delete restrict,
  party text not null check (party in ('host', 'client')),
  user_id uuid not null references public.accounts (id) on delete restrict,
  method text not null check (method in ('click', 'instant_consent')),
  signed_name text not null check (char_length(signed_name) between 1 and 120),
  signed_at timestamptz not null default now(),
  ip inet,
  user_agent text check (char_length(user_agent) <= 500),
  identity_verification_id uuid not null references public.identity_verifications (id) on delete restrict,
  pdf_sha256 text not null check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  instant_consent_id uuid references public.instant_book_consents (id) on delete restrict,
  unique (contract_id, party),
  check ((method = 'instant_consent') = (instant_consent_id is not null)),
  check (method = 'click' or party = 'host')
);

comment on table public.contract_signatures is
  'Firmas electrónicas simples (E-SIGN/UETA) de cada contrato, con su evidencia. Solo el servidor las lee y escribe.';

create index contract_signatures_user_id_idx on public.contract_signatures (user_id);

alter table public.contract_signatures enable row level security;
revoke all on table public.contract_signatures from anon, authenticated;


-- Cuando cambia el estado de un contrato (o llega su PDF), las dos partes lo reciben en el canal
-- privado de la conversación y la tarjeta se actualiza sola. Solo ids y estado: cada navegador
-- vuelve a pedir la tarjeta al servidor.
create function private.broadcast_contract_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('id', new.id, 'quoteId', new.quote_id, 'status', new.status),
    'contract',
    'conversation:' || new.conversation_id::text,
    true
  );
  return null;
end $$;

revoke all on function private.broadcast_contract_status() from public;

create trigger contracts_broadcast_status
  after update of status, sha256 on public.contracts
  for each row
  when (old.status is distinct from new.status or old.sha256 is distinct from new.sha256)
  execute function private.broadcast_contract_status();
