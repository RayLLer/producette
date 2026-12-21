-- Fotos en el chat antes del contrato (N6 parte 2b; decisiones del 15 de diciembre de 2026 en la
-- sección 5; docs/chat.md). Reglas puras en lib/domain/chat.ts.
-- El navegador sube el original al bucket privado photo-uploads con una URL firmada; el servidor
-- lo procesa con sharp (sin EXIF ni GPS), guarda las versiones en el bucket privado chat-files y
-- borra el original. Las fotos se ven solo con URLs firmadas de corta duración, después de
-- comprobar que quien pide es una de las dos personas. Sin ON DELETE CASCADE.

-- Las fotos de cada mensaje, en orden. Viajan con el mensaje por Realtime: son solo ids, sin
-- rutas ni URLs. Hasta 5 por mensaje; con fotos, el texto es opcional.
alter table public.messages
  add column photo_ids uuid[] not null default '{}' check (cardinality(photo_ids) <= 5);

-- Se relaja el check del texto para los mensajes solo con fotos (los existentes lo cumplen).
alter table public.messages drop constraint messages_body_check;
alter table public.messages
  add constraint messages_body_check check (
    length(trim(body)) <= 4000 and (length(trim(body)) >= 1 or cardinality(photo_ids) >= 1)
  );

comment on column public.messages.photo_ids is
  'Fotos del mensaje (message_photos), en orden. Un mensaje con fotos cuenta como uno del límite.';

-- Una foto ya procesada. message_id es nulo entre el procesamiento y el envío; si nunca se
-- envía, el proceso nocturno la borra a las 24 h. Se conserva mientras exista la conversación.
create table public.message_photos (
  id uuid primary key,
  conversation_id uuid not null references public.conversations (id) on delete restrict,
  uploader_user_id uuid not null references public.accounts (id) on delete restrict,
  message_id uuid references public.messages (id) on delete restrict,
  width integer not null check (width between 1 and 1600),
  height integer not null check (height between 1 and 20000),
  created_at timestamptz not null default now()
);

comment on table public.message_photos is
  'Fotos del chat, ya sin metadatos, en el bucket privado chat-files. Interna: el servidor autoriza y firma las URLs.';

create index message_photos_conversation_id_idx on public.message_photos (conversation_id);
create index message_photos_uploader_user_id_idx on public.message_photos (uploader_user_id);
create index message_photos_message_id_idx on public.message_photos (message_id);
create index message_photos_unsent_idx on public.message_photos (created_at) where message_id is null;

alter table public.message_photos enable row level security;
-- Sin políticas ni grants: el navegador ve las fotos solo por URLs firmadas que crea el servidor.
revoke all on table public.message_photos from anon, authenticated;

-- El mensaje emitido por Realtime ahora lleva sus fotos.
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
