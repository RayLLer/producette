'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { CHAT_PHOTO_TYPES, MAX_CHAT_PHOTOS, MAX_MESSAGE_LENGTH, MESSAGE_LIMIT, chatLimit, isAcceptedChatPhoto } from '@/lib/domain/chat';
import type { ChatMessage, ChatSide } from '@/lib/server/chat';
import type { QuoteCard } from '@/lib/server/quotes';
import { Link } from '@/i18n/navigation';
import { QuoteCardView } from '@/components/quotes/quote-card';
import {
  createChatPhotoUploadAction,
  markChatRead,
  processChatPhotoAction,
  sendChatMessage,
} from '@/app/[locale]/(app)/chat-actions';

/** What the broadcast trigger of the chat migration sends with each saved message. */
interface Broadcast extends ChatMessage {
  messageCount: number;
}

function isBroadcast(value: unknown): value is Broadcast {
  const v = value as Partial<Broadcast> | null;
  return Boolean(
    v &&
      typeof v.id === 'string' &&
      typeof v.body === 'string' &&
      typeof v.senderUserId === 'string' &&
      typeof v.messageCount === 'number' &&
      Array.isArray(v.photoIds) &&
      v.photoIds.every((p) => typeof p === 'string') &&
      (v.quoteId === null || typeof v.quoteId === 'string'),
  );
}

/** A photo chosen in the composer; id is set once the server processed it (kept for a retry). */
interface Draft {
  key: string;
  file: File;
  preview: string;
  id?: string;
}

/** A photo is always loaded through the route that checks the session (docs/chat.md). */
const photoSrc = (id: string, width: 400 | 1600) => `/api/chat-photos/${id}?w=${width}`;

function merge(list: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * The messages of one conversation and the composer (N6 part 2a). Sends through the Server
 * Action (filter and limit on the server); receives the other person's messages by Realtime on
 * the private channel conversation:<id> (read-only: the browser never emits). On reconnecting it
 * reloads from the server, because Realtime doesn't replay what happened while disconnected.
 */
export function ChatThread({
  conversationId,
  viewerId,
  side,
  initialMessages,
  initialCount,
  available,
  quoteCards,
}: {
  conversationId: string;
  viewerId: string;
  side: ChatSide;
  initialMessages: ChatMessage[];
  initialCount: number;
  available: boolean;
  /** Quote cards of this conversation as the viewer's side sees them (N7). */
  quoteCards: Record<string, QuoteCard>;
}) {
  const t = useTranslations('Chat');
  const format = useFormatter();
  const router = useRouter();
  const id = useId();
  // What arrived live or was sent here; a server reload (router.refresh) brings new initial props
  // and both lists merge, so nothing that arrived live is lost.
  const [arrived, setArrived] = useState<ChatMessage[]>([]);
  const [liveCount, setLiveCount] = useState(0);
  const messages = useMemo(() => merge(initialMessages, arrived), [initialMessages, arrived]);
  const count = Math.max(initialCount, liveCount);
  const [body, setBody] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [maskedNotice, setMaskedNotice] = useState(false);
  const [live, setLive] = useState(false);
  const [pending, startTransition] = useTransition();
  const listRef = useRef<HTMLOListElement>(null);

  const markRead = useCallback(() => {
    if (document.visibilityState === 'visible') void markChatRead({ conversationId, side });
  }, [conversationId, side]);

  useEffect(() => {
    markRead();
    document.addEventListener('visibilitychange', markRead);
    return () => document.removeEventListener('visibilitychange', markRead);
  }, [markRead]);

  useEffect(() => {
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    void (async () => {
      await supabase.realtime.setAuth(); // the session token authorizes the private channel
      if (cancelled) return;
      channel = supabase
        .channel(`conversation:${conversationId}`, { config: { private: true } })
        .on('broadcast', { event: 'message' }, ({ payload }) => {
          if (!isBroadcast(payload)) return;
          const { messageCount, ...message } = payload;
          setArrived((current) => merge(current, [message]));
          // A quote card resets the counter to 0: the newest count wins, not the largest.
          setLiveCount((current) => (message.quoteId ? messageCount : Math.max(current, messageCount)));
          if (message.senderUserId !== viewerId) markRead();
          // The card itself comes from the server, with each side's amounts.
          if (message.quoteId) router.refresh();
        })
        // A quote changed status (seen, withdrawn, expired…): read the cards again.
        .on('broadcast', { event: 'quote' }, () => router.refresh())
        // Its contract changed (PDF ready, signed, expired…): the card shows it (N8).
        .on('broadcast', { event: 'contract' }, () => router.refresh())
        .subscribe((status) => {
          setLive(status === 'SUBSCRIBED');
          // Listening (first time or after a reconnect): catch up from the server with whatever
          // happened since the page was rendered. Without it, a message or a quote status sent
          // in that gap (e.g. the Client sees the quote while the Host's page is still loading
          // after sending it) would only show on the next reload.
          if (status === 'SUBSCRIBED') router.refresh();
        });
    })();
    return () => {
      cancelled = true;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [conversationId, viewerId, markRead, router]);

  // Keep the newest message in view (the list scrolls inside its own box).
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  const limit = chatLimit(count);
  const canWrite = available && limit.state !== 'paused';

  // Free the previews' object URLs when the thread goes away.
  const draftsRef = useRef(drafts);
  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);
  useEffect(() => () => draftsRef.current.forEach((d) => URL.revokeObjectURL(d.preview)), []);

  function addPhotos(files: FileList) {
    setError(null);
    const chosen = Array.from(files);
    if (fileInput.current) fileInput.current.value = '';
    if (drafts.length + chosen.length > MAX_CHAT_PHOTOS) return setError('tooManyPhotos');
    if (chosen.some((f) => !isAcceptedChatPhoto(f.type, f.size))) return setError('typeInvalid');
    setDrafts((current) => [
      ...current,
      ...chosen.map((file) => ({ key: crypto.randomUUID(), file, preview: URL.createObjectURL(file) })),
    ]);
  }

  function removePhoto(key: string) {
    setDrafts((current) => {
      const gone = current.find((d) => d.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return current.filter((d) => d.key !== key);
    });
  }

  /** Uploads and processes each photo not yet processed, one at a time; returns their ids. */
  async function uploadDrafts(list: Draft[]): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
    const supabase = createClient();
    const ids: string[] = [];
    let done = list.filter((d) => d.id).length;
    setProgress({ done, total: list.length });
    for (const d of list) {
      if (d.id) {
        ids.push(d.id);
        continue;
      }
      const ticket = await createChatPhotoUploadAction({ conversationId, contentType: d.file.type, size: d.file.size });
      if (!ticket.ok) return ticket;
      const { error: uploadError } = await supabase.storage
        .from('photo-uploads')
        .uploadToSignedUrl(ticket.path, ticket.token, d.file, { contentType: d.file.type });
      if (uploadError) return { ok: false, error: 'uploadFailed' };
      const processed = await processChatPhotoAction({ conversationId, path: ticket.path });
      if (!processed.ok) return processed;
      ids.push(processed.id);
      // Remember it: if sending fails, a retry doesn't upload this photo again.
      setDrafts((current) => current.map((x) => (x.key === d.key ? { ...x, id: processed.id } : x)));
      setProgress({ done: ++done, total: list.length });
    }
    return { ok: true, ids };
  }

  function send() {
    const text = body;
    const photos = drafts;
    if ((!text.trim() && photos.length === 0) || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        let photoIds: string[] = [];
        if (photos.length > 0) {
          const uploaded = await uploadDrafts(photos);
          if (!uploaded.ok) return failed(uploaded.error);
          photoIds = uploaded.ids;
        }
        const result = await sendChatMessage({ conversationId, body: text, photoIds });
        if (!result.ok) return failed(result.error);
        setArrived((current) => merge(current, [result.message]));
        setLiveCount((current) => Math.max(current, result.messageCount));
        setMaskedNotice(result.message.masked);
        setBody('');
        photos.forEach((d) => URL.revokeObjectURL(d.preview));
        setDrafts([]);
      } catch {
        failed('generic');
      } finally {
        setProgress(null);
      }
    });
  }

  function failed(code: string) {
    setError(code);
    if (code === 'paused') setLiveCount((current) => Math.max(current, MESSAGE_LIMIT));
  }

  return (
    // data-realtime tells the e2e tests when the channel is listening.
    <section aria-labelledby={`${id}-title`} data-realtime={live ? 'on' : 'off'} className="grid gap-3">
      <h2 id={`${id}-title`} className="sr-only">
        {t('threadTitle')}
      </h2>
      <ol
        ref={listRef}
        aria-live="polite"
        className="grid max-h-[60dvh] min-h-48 content-start gap-3 overflow-y-auto rounded-lg border bg-card p-3 tablet:p-4"
      >
        {messages.length === 0 && <li className="self-center text-center text-sm text-muted-foreground">{t('emptyThread')}</li>}
        {messages.map((m) => {
          const mine = m.senderUserId === viewerId;
          if (m.quoteId) {
            const card = quoteCards[m.quoteId];
            return (
              <li key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
                {card ? <QuoteCardView card={card} side={side} /> : <p className="text-sm text-muted-foreground">{t('quoteLoading')}</p>}
              </li>
            );
          }
          return (
            <li key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'grid max-w-[85%] gap-1 rounded-2xl px-3.5 py-2 text-sm tablet:max-w-[70%]',
                  mine ? 'bg-secondary text-secondary-foreground' : 'bg-muted',
                )}
              >
                {m.photoIds.length > 0 && (
                  <ul className={cn('grid gap-1.5', m.photoIds.length > 1 && 'grid-cols-2')}>
                    {m.photoIds.map((photoId, i) => (
                      <li key={photoId}>
                        <a
                          href={photoSrc(photoId, 1600)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {/* Private photo behind a short signed URL: next/image can't optimize it. */}
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photoSrc(photoId, 400)}
                            alt={t('photos.alt', { index: i + 1, count: m.photoIds.length })}
                            loading="lazy"
                            className="aspect-square w-full max-w-60 bg-background/40 object-cover"
                          />
                          <span className="sr-only">{t('photos.open')}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {/* In its original language (CLAUDE.md: no translation). */}
                {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                {m.masked && <p className={cn('text-xs', mine ? 'text-secondary-foreground/80' : 'text-muted-foreground')}>{t('masked')}</p>}
                <time dateTime={m.createdAt} className={cn('text-xs', mine ? 'text-secondary-foreground/80' : 'text-muted-foreground')}>
                  {format.dateTime(new Date(m.createdAt), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </time>
              </div>
            </li>
          );
        })}
      </ol>

      {side === 'host' && available && (
        // Always visible (alcance 414): a quote also reopens a paused chat.
        <Link
          href={`/host/quotes/new?conversation=${conversationId}`}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-md border bg-card px-4 text-sm font-medium hover:bg-secondary/40 tablet:w-fit"
        >
          {t('sendQuote')}
        </Link>
      )}

      {!available ? (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm">
          {t('unavailable')}
        </p>
      ) : limit.state === 'paused' ? (
        <div role="status" className="grid gap-1 rounded-lg border border-primary/40 bg-primary/10 p-4 text-sm">
          <p className="font-semibold">{t('paused.title')}</p>
          <p>{t(`paused.${side}`, { limit: MESSAGE_LIMIT })}</p>
        </div>
      ) : (
        <p role="status" className={cn('text-xs', limit.state === 'warning' ? 'font-medium text-coral-text' : 'text-muted-foreground')}>
          {limit.state === 'warning'
            ? t(`warning.${side}`, { remaining: limit.remaining, limit: MESSAGE_LIMIT })
            : t('counter', { count, limit: MESSAGE_LIMIT })}
        </p>
      )}

      {canWrite && (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label htmlFor={`${id}-body`} className="sr-only">
            {t('label')}
          </label>
          {drafts.length > 0 && (
            <div className="grid gap-2">
              <ul aria-label={t('photos.selected', { count: drafts.length, max: MAX_CHAT_PHOTOS })} className="flex flex-wrap gap-2">
                {drafts.map((d, i) => (
                  <li key={d.key} className="relative">
                    {/* A local preview (object URL) of a file not uploaded yet. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={d.preview}
                      alt={t('photos.alt', { index: i + 1, count: drafts.length })}
                      className="size-20 rounded-lg border bg-muted object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removePhoto(d.key)}
                      disabled={pending}
                      aria-label={t('photos.remove', { index: i + 1 })}
                      className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full border bg-background text-sm shadow-sm hover:bg-secondary disabled:opacity-60"
                    >
                      <span aria-hidden>×</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="text-xs font-medium">{t('photos.rule')}</p>
            </div>
          )}
          <div className="flex flex-col gap-2 tablet:flex-row tablet:items-end">
            <textarea
              id={`${id}-body`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  send();
                }
              }}
              rows={2}
              maxLength={MAX_MESSAGE_LENGTH}
              placeholder={t('placeholder')}
              aria-describedby={`${id}-hint`}
              className="min-h-11 flex-1 resize-y rounded-2xl border bg-background px-4 py-2.5 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring tablet:text-sm"
            />
            <div className="flex gap-2">
              <label
                className={cn(
                  'inline-flex h-11 flex-1 cursor-pointer items-center justify-center rounded-md border bg-card px-4 text-sm font-medium hover:bg-secondary tablet:flex-none',
                  'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60',
                )}
              >
                {t('photos.add')}
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  accept={CHAT_PHOTO_TYPES.join(',')}
                  disabled={pending || drafts.length >= MAX_CHAT_PHOTOS}
                  className="sr-only"
                  onChange={(e) => e.target.files?.length && addPhotos(e.target.files)}
                />
              </label>
              <Button type="submit" disabled={pending || (!body.trim() && drafts.length === 0)} className="h-11 flex-1 px-6 tablet:flex-none">
                {progress ? t('photos.uploading', progress) : pending ? t('sending') : t('send')}
              </Button>
            </div>
          </div>
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {t('originalLanguage')} {t('shortcut')} {t('photos.hint', { max: MAX_CHAT_PHOTOS })}
          </p>
          {maskedNotice && (
            <p role="status" className="text-sm">
              {t('maskedSent')}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t(`errors.${error}` as 'errors.generic', { max: MAX_MESSAGE_LENGTH, photos: MAX_CHAT_PHOTOS })}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
