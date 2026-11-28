-- Aceptaciones legales del onboarding (alcance: "aceptación activa de Términos y Privacidad
-- guardando fecha, hora y versión"; "mayor de 18 años"). Una fila por documento y versión
-- aceptada; las versiones vigentes viven en lib/domain/onboarding.ts (LEGAL_VERSIONS).
--   document  terms | privacy | adult (declaración de ser mayor de 18 años)
--   ip        IP desde la que se aceptó (evidencia); user_agent recortado a 512 caracteres
-- Es evidencia legal: solo inserción, sin cambios ni borrados, y se conserva aunque la cuenta
-- se anonimice (on delete restrict). Solo el servidor la escribe y la lee: sin grants.

create table public.legal_acceptances (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.accounts (id) on delete restrict,
  document text not null check (document in ('terms', 'privacy', 'adult')),
  version text not null check (length(version) between 1 and 40),
  accepted_at timestamptz not null default now(),
  ip inet,
  user_agent text check (length(user_agent) <= 512),
  unique (user_id, document, version)
);

create index legal_acceptances_user_id_idx on public.legal_acceptances (user_id);

alter table public.legal_acceptances enable row level security;
revoke all on table public.legal_acceptances from anon, authenticated;

create or replace function private.legal_acceptances_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'legal_acceptances es solo de inserción';
end $$;

revoke all on function private.legal_acceptances_immutable() from public;

create trigger legal_acceptances_no_update_delete
  before update or delete on public.legal_acceptances
  for each row execute function private.legal_acceptances_immutable();

create trigger legal_acceptances_no_truncate
  before truncate on public.legal_acceptances
  for each statement execute function private.legal_acceptances_immutable();
