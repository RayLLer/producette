-- Verificación de identidad con Stripe Identity (alcance 15, 58, 247; docs/identidad.md).
-- Una fila por intento (sesión de Stripe). Producette guarda solo el estado, el id de la sesión
-- y el código del último error; nunca imágenes, nombre, fecha de nacimiento ni número de
-- documento (quedan en Stripe).
--   created         -> fila creada antes de llamar a Stripe (clave de idempotencia = id de la fila)
--   requires_input  -> Stripe necesita que la persona lo intente de nuevo (last_error_code)
--   processing      -> Stripe está revisando
--   verified        -> verificada; además se marca accounts.identity_verified_at
--   canceled        -> sesión cancelada; un nuevo intento crea otra
-- Solo el servidor escribe y lee esta tabla: sin grants al navegador.

create table public.identity_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.accounts (id) on delete restrict,
  stripe_session_id text unique,
  status text not null default 'created'
    check (status in ('created', 'requires_input', 'processing', 'verified', 'canceled')),
  last_error_code text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'verified') = (verified_at is not null))
);

create index identity_verifications_user_id_idx on public.identity_verifications (user_id, created_at desc);

create trigger identity_verifications_set_updated_at
  before update on public.identity_verifications
  for each row execute function private.set_updated_at();

alter table public.identity_verifications enable row level security;
revoke all on table public.identity_verifications from anon, authenticated;

-- Marca rápida para la insignia "Identidad verificada" y para requireVerified().
-- La persona puede leer su propia fila de accounts (grant existente); no puede escribirla.
alter table public.accounts add column identity_verified_at timestamptz;

comment on column public.accounts.identity_verified_at is
  'Fecha en que Stripe Identity verificó a la persona (webhook). Nulo = sin verificar.';
