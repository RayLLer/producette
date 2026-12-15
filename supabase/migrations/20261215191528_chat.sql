-- Chat de texto antes del contrato (N6 parte 2a; alcance 93-106; decisiones del 15 de diciembre de
-- 2026 en la sección 5; docs/chat.md). Reglas puras en lib/domain/chat.ts.
-- Los mensajes los inserta solo el servidor (Drizzle, después de requireUser()), que aplica el
-- filtro de datos de contacto y el límite de 20 mensajes. El navegador lee lo suyo y recibe los
-- mensajes nuevos por Realtime (broadcast en canales privados). Sin ON DELETE CASCADE.

-- Contador del límite y estado de lectura de cada persona.
alter table public.conversations
  add column message_count integer not null default 0 check (message_count >= 0),
  add column client_last_read_at timestamptz,
  add column host_last_read_at timestamptz;

comment on column public.conversations.message_count is
  'Mensajes de las dos personas desde que empezó la cuenta. Con 20 el chat se pausa; una cotización (N7) la reinicia.';
comment on column public.conversations.client_last_read_at is
  'Hasta cuándo leyó el Cliente. Lo posterior del Host cuenta como sin leer.';
comment on column public.conversations.host_last_read_at is
  'Hasta cuándo leyó el Host. Lo posterior del Cliente cuenta como sin leer.';

-- Mensaje ya filtrado: lo que ven las dos personas. El texto original de un mensaje tapado vive
-- en message_blocks, que el navegador no lee. Esta tabla no puede tener columnas que la otra
-- persona no deba ver: Realtime envía la fila a las dos.
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete restrict,
  sender_user_id uuid not null references public.accounts (id) on delete restrict,
  -- Hasta 2000 caracteres al escribir; tapar un @usuario corto puede alargarlo un poco.
  body text not null check (length(trim(body)) between 1 and 4000),
  -- El filtro tapó algo con "•••".
  masked boolean not null default false,
  created_at timestamptz not null default now()
);

comment on table public.messages is
  'Mensajes del chat, ya filtrados. Solo los inserta el servidor; las dos personas de la conversación los leen.';

create index messages_conversation_id_idx on public.messages (conversation_id, created_at);
create index messages_sender_user_id_idx on public.messages (sender_user_id);

alter table public.messages enable row level security;
create policy "messages: las dos personas de la conversación los leen"
  on public.messages for select to authenticated
  using (
    exists (
      select 1 from public.conversations c
      where c.id = messages.conversation_id
        and (c.client_user_id = (select auth.uid()) or c.host_user_id = (select auth.uid()))
    )
  );
-- Sin insert/update/delete para el navegador: el servidor aplica el filtro (CLAUDE.md).
revoke all on table public.messages from anon, authenticated;
grant select on table public.messages to authenticated;

-- Registro de bloqueos del filtro: el texto original y qué se encontró. Solo para el panel (admin
-- y soporte revisan si el bloqueo fue adecuado). Las dos personas ven el mensaje tapado.
create table public.message_blocks (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.messages (id) on delete restrict,
  conversation_id uuid not null references public.conversations (id) on delete restrict,
  sender_user_id uuid not null references public.accounts (id) on delete restrict,
  original_body text not null check (length(trim(original_body)) between 1 and 2000),
  kinds text[] not null check (cardinality(kinds) > 0 and kinds <@ array['phone', 'email', 'handle', 'app']),
  reviewed_at timestamptz,
  reviewed_by uuid references public.accounts (id) on delete restrict,
  created_at timestamptz not null default now(),
  check ((reviewed_at is null) = (reviewed_by is null))
);

comment on table public.message_blocks is
  'Mensajes tapados por el filtro, con su texto original. Interna: solo el panel la lee.';

create index message_blocks_conversation_id_idx on public.message_blocks (conversation_id, created_at);
create index message_blocks_sender_user_id_idx on public.message_blocks (sender_user_id);
create index message_blocks_unreviewed_idx on public.message_blocks (conversation_id) where reviewed_at is null;

alter table public.message_blocks enable row level security;
-- Sin políticas ni grants: tabla interna, como audit_log.
revoke all on table public.message_blocks from anon, authenticated;

-- Realtime: cada mensaje guardado se emite en el canal privado conversation:<id>, con el contador
-- ya actualizado (el servidor lo sube en la misma transacción, antes de insertar).
create function private.broadcast_message()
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

create trigger messages_broadcast
  after insert on public.messages
  for each row execute function private.broadcast_message();

-- Quién recibe un canal: solo las dos personas de la conversación. Se compara como texto, así un
-- topic mal formado no rompe la consulta. Sin política de insert: el navegador no emite.
create policy "chat: las dos personas reciben su conversación"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and exists (
      select 1 from public.conversations c
      where 'conversation:' || c.id::text = (select realtime.topic())
        and (c.client_user_id = (select auth.uid()) or c.host_user_id = (select auth.uid()))
    )
  );
