-- Pagos (N8, parte 8b; decisiones del 28 de diciembre de 2026 y del 2 de enero de 2027).
--
-- Un pago por contrato: el Cliente firma y paga en un solo paso, precio + 5% de Pago Protegido,
-- con un PaymentIntent de la plataforma (cargos y transferencias separados: transfer_group, nunca
-- application_fee_amount). La fila nace ANTES de llamar a Stripe, con los montos congelados de la
-- cotización; el id de la fila deriva la clave de idempotencia. El estado lo cambia el webhook
-- (payment_intent.*), nunca el navegador.
--
-- Tabla de dinero: solo la usa el servidor (Drizzle). RLS activado, sin políticas y sin grants
-- para anon ni authenticated (CLAUDE.md). Sin ON DELETE CASCADE: los pagos se guardan 7 años.

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null unique references public.contracts (id) on delete restrict,
  quote_id uuid not null references public.quotes (id) on delete restrict,
  client_user_id uuid not null references public.accounts (id) on delete restrict,
  host_user_id uuid not null references public.accounts (id) on delete restrict,
  -- Congelados de la cotización al firmar: lo que paga el Cliente, y cómo se reparte.
  amount_cents integer not null check (amount_cents > 0),
  price_cents integer not null check (price_cents > 0),
  client_fee_cents integer not null check (client_fee_cents >= 0),
  platform_fee_cents integer not null check (platform_fee_cents >= 0),
  host_net_cents integer not null check (host_net_cents >= 0),
  currency text not null default 'usd' check (currency = 'usd'),
  transfer_group text not null unique check (char_length(transfer_group) <= 100),
  status text not null default 'pending'
    check (status in ('pending', 'requires_action', 'processing', 'succeeded', 'canceled')),
  stripe_customer_id text check (char_length(stripe_customer_id) <= 100),
  stripe_payment_intent_id text unique check (char_length(stripe_payment_intent_id) <= 100),
  stripe_charge_id text check (char_length(stripe_charge_id) <= 100),
  -- La tarjeta guardada para cargos que el Cliente confirme después (N9).
  stripe_payment_method_id text check (char_length(stripe_payment_method_id) <= 100),
  -- Código corto del último rechazo (card_declined, insufficient_funds…), sin datos personales.
  last_error_code text check (char_length(last_error_code) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  succeeded_at timestamptz,
  canceled_at timestamptz,
  check (amount_cents = price_cents + client_fee_cents),
  check (host_net_cents = price_cents - platform_fee_cents),
  check ((status = 'succeeded') = (succeeded_at is not null)),
  check ((status = 'canceled') = (canceled_at is not null)),
  check (status = 'pending' or stripe_payment_intent_id is not null)
);

comment on table public.payments is
  'Pago Protegido de cada contrato (N8). Solo el servidor; el estado lo cambia el webhook de Stripe.';

alter table public.payments enable row level security;
-- Sin políticas: el navegador no lee ni escribe pagos.
revoke all on table public.payments from anon, authenticated;

create index payments_client_user_id_idx on public.payments (client_user_id);
create index payments_host_user_id_idx on public.payments (host_user_id);
create index payments_quote_id_idx on public.payments (quote_id);
-- Los que sweep revisa al vencer su contrato.
create index payments_open_idx on public.payments (contract_id) where status in ('pending', 'requires_action', 'processing');
