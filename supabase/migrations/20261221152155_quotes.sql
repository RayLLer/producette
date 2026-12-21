-- Cotizaciones (N7; alcance 32-35 y 108-126; decisiones del 21 de diciembre de 2026 en la
-- sección 5; docs/cotizaciones.md). Reglas puras en lib/domain/quotes.ts; montos con
-- lib/domain/fees.ts y plazos con lib/domain/deadlines.ts.
-- Solo el servidor escribe, dentro de una transacción (CLAUDE.md, dinero): el navegador no tiene
-- grants de insert, update ni delete. Sin ON DELETE CASCADE.

-- Una cotización o una contraoferta. Una cotización enviada no se edita: la contraoferta es una
-- fila nueva (kind = 'counter') enlazada a la anterior con previous_quote_id. Las tasas y los
-- montos se guardan en la fila; un cambio de fee_settings nunca la toca.
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete restrict,
  listing_id uuid not null references public.listings (id) on delete restrict,
  -- La solicitud que responde, si vino de una.
  request_id uuid references public.booking_requests (id) on delete restrict,
  previous_quote_id uuid references public.quotes (id) on delete restrict,
  kind text not null default 'quote' check (kind in ('quote', 'counter')),
  version integer not null default 1 check (version >= 1),
  client_user_id uuid not null references public.accounts (id) on delete restrict,
  host_user_id uuid not null references public.accounts (id) on delete restrict,
  status text not null default 'draft' check (
    status in ('draft', 'sent', 'viewed', 'countered', 'accepted', 'rejected', 'withdrawn', 'expired', 'converted')
  ),
  title text not null check (length(trim(title)) between 1 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  people integer check (people >= 1),
  production_type_key text references public.production_types (key) on delete restrict,
  -- Cláusula adicional: la escribe el Host; el Cliente puede proponer otra en la contraoferta.
  clause text check (length(clause) <= 2000),
  -- Nota del Cliente en una contraoferta.
  note text check (length(note) <= 500),
  -- Total antes del 5% del Cliente, y lo que sale de él con las tasas aplicadas.
  price_cents integer not null check (price_cents between 100 and 99999999),
  client_fee_cents integer not null check (client_fee_cents >= 0),
  client_total_cents integer not null,
  platform_fee_cents integer not null check (platform_fee_cents >= 0),
  host_net_cents integer not null,
  applied_client_bps integer not null check (applied_client_bps between 0 and 10000),
  applied_platform_bps integer not null check (applied_platform_bps between 0 and 10000),
  -- Días de validez que eligió el Host (1 a 7); solo en cotizaciones.
  validity_days integer check (validity_days between 1 and 7),
  -- Enviada o vista: vence en esta fecha. Contraoferta: plazo del Host para responder.
  valid_until timestamptz,
  sent_at timestamptz,
  viewed_at timestamptz,
  responded_at timestamptz,
  closed_at timestamptz,
  -- Favorita del Cliente: no cambia el estado.
  client_favorite_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (client_total_cents = price_cents + client_fee_cents),
  check (host_net_cents = price_cents - platform_fee_cents),
  check (client_user_id <> host_user_id),
  check (kind = 'quote' or (previous_quote_id is not null and validity_days is null)),
  check ((status = 'draft') = (sent_at is null)),
  check (status = 'draft' or valid_until is not null)
);

comment on table public.quotes is
  'Cotizaciones y contraofertas (N7). Solo escribe el servidor. Tasas y montos congelados en cada fila.';
comment on column public.quotes.price_cents is
  'Total antes del 5% del Cliente. En una cotización, la suma de sus líneas; en una contraoferta, lo que propone el Cliente.';

-- Una contraoferta por cotización.
create unique index quotes_one_counter_idx on public.quotes (previous_quote_id) where kind = 'counter';
create index quotes_conversation_id_idx on public.quotes (conversation_id, created_at);
create index quotes_listing_id_idx on public.quotes (listing_id);
create index quotes_request_id_idx on public.quotes (request_id);
create index quotes_client_user_id_idx on public.quotes (client_user_id, created_at desc);
create index quotes_host_user_id_idx on public.quotes (host_user_id, created_at desc);
create index quotes_production_type_key_idx on public.quotes (production_type_key);
-- Para el vencimiento en sweep.
create index quotes_active_valid_until_idx on public.quotes (valid_until) where status in ('sent', 'viewed');

alter table public.quotes enable row level security;

create policy "quotes: el Host lee las suyas"
  on public.quotes for select to authenticated
  using (host_user_id = (select auth.uid()));

create policy "quotes: el Cliente lee las enviadas"
  on public.quotes for select to authenticated
  using (client_user_id = (select auth.uid()) and status <> 'draft');

-- Sin la comisión, el neto ni la tasa del Host: el Cliente no debe ver la tasa que paga el Host
-- (fundador, enlace propio). Las pantallas leen con el servidor, que muestra a cada parte lo suyo.
revoke all on table public.quotes from anon, authenticated;
grant select (
  id, conversation_id, listing_id, request_id, previous_quote_id, kind, version, client_user_id,
  host_user_id, status, title, starts_at, ends_at, people, production_type_key, clause, note,
  price_cents, client_fee_cents, client_total_cents, applied_client_bps, validity_days, valid_until,
  sent_at, viewed_at, responded_at, closed_at, client_favorite_at, created_at
) on public.quotes to authenticated;

-- Las líneas de una cotización, en orden. Una contraoferta no tiene líneas: propone solo el total.
create table public.quote_lines (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete restrict,
  position smallint not null check (position between 0 and 19),
  kind text not null check (kind in ('hours', 'day', 'overtime', 'cleaning', 'extra', 'discount')),
  -- Escrita por el Host, en su idioma original. Obligatoria en extras y descuentos.
  description text not null default '' check (length(description) <= 120),
  quantity integer not null check (quantity between 1 and 999),
  unit_cents integer not null check (unit_cents between 1 and 99999999),
  unique (quote_id, position)
);

comment on table public.quote_lines is 'Líneas de una cotización (N7). Un descuento resta. Solo escribe el servidor.';

alter table public.quote_lines enable row level security;

create policy "quote_lines: las dos partes leen las de sus cotizaciones"
  on public.quote_lines for select to authenticated
  using (
    exists (
      select 1 from public.quotes q
      where q.id = quote_lines.quote_id
        and (q.host_user_id = (select auth.uid()) or (q.client_user_id = (select auth.uid()) and q.status <> 'draft'))
    )
  );

revoke all on table public.quote_lines from anon, authenticated;
grant select on table public.quote_lines to authenticated;

-- La tarjeta de la cotización en el chat es un mensaje con quote_id (sin texto). No cuenta para
-- el límite de 20: enviar una cotización reinicia el contador.
alter table public.messages
  add column quote_id uuid references public.quotes (id) on delete restrict;

create index messages_quote_id_idx on public.messages (quote_id);

-- Se relaja el check del texto para las tarjetas (los mensajes existentes lo cumplen).
alter table public.messages drop constraint messages_body_check;
alter table public.messages
  add constraint messages_body_check check (
    length(trim(body)) <= 4000
    and (length(trim(body)) >= 1 or cardinality(photo_ids) >= 1 or quote_id is not null)
  );

comment on column public.messages.quote_id is
  'Tarjeta de una cotización o contraoferta (N7). El mensaje no lleva texto ni cuenta para el límite.';

-- El mensaje emitido por Realtime ahora lleva su cotización.
create or replace function private.broadcast_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  sent integer;
begin
  select c.message_count into sent from public.conversations c where c.id = new.conversation_id;
  perform realtime.send(
    jsonb_build_object(
      'id', new.id,
      'senderUserId', new.sender_user_id,
      'body', new.body,
      'masked', new.masked,
      'photoIds', to_jsonb(new.photo_ids),
      'quoteId', new.quote_id,
      'createdAt', new.created_at,
      'messageCount', sent
    ),
    'message',
    'conversation:' || new.conversation_id::text,
    true
  );
  return null;
end $$;

revoke all on function private.broadcast_message() from public;

-- Cuando cambia el estado de una cotización, las dos partes lo reciben en el canal privado de la
-- conversación y la tarjeta se actualiza sola. Solo el id y el estado: cada navegador vuelve a
-- pedir la tarjeta al servidor, que muestra a cada parte sus montos.
create function private.broadcast_quote_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('id', new.id, 'status', new.status),
    'quote',
    'conversation:' || new.conversation_id::text,
    true
  );
  return null;
end $$;

revoke all on function private.broadcast_quote_status() from public;

create trigger quotes_broadcast_status
  after update of status on public.quotes
  for each row
  when (old.status is distinct from new.status)
  execute function private.broadcast_quote_status();
