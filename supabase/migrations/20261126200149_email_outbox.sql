-- Cola de emails que no pueden perderse: contrato, pago, liberación, reembolso y disputa
-- (docs/emails.md). La acción del servidor escribe la fila en la MISMA transacción que el
-- cambio de estado; el proceso send-email-outbox de sweep la envía cada minuto con la clave
-- de idempotencia outbox/<id>, así un fallo de Resend o de la función nunca pierde el email
-- ni lo manda dos veces.
--   pending  -> espera su próximo intento (next_attempt_at)
--   sent     -> Resend lo aceptó (resend_id)
--   skipped  -> no se envía: destinatario fuera de la lista permitida (fuera de producción)
--               o cuenta anonimizada; skip_reason dice cuál
--   failed   -> error no reintentable o se agotaron los intentos; revisar a mano
-- El destinatario es una cuenta: el email y el idioma se leen al enviar, no se copian aquí.
-- Tabla interna: sin grants al navegador.

create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  template text not null,
  to_user_id uuid not null references public.accounts (id) on delete restrict,
  props jsonb not null default '{}'::jsonb,
  dedupe_key text unique,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'skipped', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz,
  last_error text,
  skip_reason text,
  resend_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'sent') = (sent_at is not null)),
  check ((status = 'skipped') = (skip_reason is not null))
);

comment on column public.email_outbox.dedupe_key is
  'Evento lógico, p. ej. contract-ready/<id>: impide encolar el mismo email dos veces.';
comment on column public.email_outbox.lease_until is
  'Mientras un sweep envía la fila, otro no la toma (se libera sola si la función se corta).';
comment on column public.email_outbox.last_error is
  'Código corto del último fallo de Resend, sin datos personales.';

create index email_outbox_pending_idx on public.email_outbox (next_attempt_at)
  where status = 'pending';
create index email_outbox_to_user_id_idx on public.email_outbox (to_user_id);

create trigger email_outbox_set_updated_at
  before update on public.email_outbox
  for each row execute function private.set_updated_at();

alter table public.email_outbox enable row level security;
revoke all on table public.email_outbox from anon, authenticated;
