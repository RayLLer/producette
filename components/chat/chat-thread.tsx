'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { MAX_MESSAGE_LENGTH, MESSAGE_LIMIT, chatLimit } from '@/lib/domain/chat';
import type { ChatMessage, ChatSide } from '@/lib/server/chat';
import { markChatRead, sendChatMessage } from '@/app/[locale]/(app)/chat-actions';

/** What the broadcast trigger of the chat migration sends with each saved message. */
interface Broadcast extends ChatMessage {
  messageCount: number;
}

function isBroadcast(value: unknown): value is Broadcast {
  const v = value as Partial<Broadcast> | null;
  return Boolean(v && typeof v.id === 'string' && typeof v.body === 'string' && typeof v.senderUserId === 'string' && typeof v.messageCount === 'number');
}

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
}: {
  conversationId: string;
  viewerId: string;
  side: ChatSide;
  initialMessages: ChatMessage[];
  initialCount: number;
  available: boolean;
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
    let subscribedBefore = false;
    void (async () => {
      await supabase.realtime.setAuth(); // the session token authorizes the private channel
      if (cancelled) return;
      channel = supabase
        .channel(`conversation:${conversationId}`, { config: { private: true } })
        .on('broadcast', { event: 'message' }, ({ payload }) => {
          if (!isBroadcast(payload)) return;
          const { messageCount, ...message } = payload;
          setArrived((current) => merge(current, [message]));
          setLiveCount((current) => Math.max(current, messageCount));
          if (message.senderUserId !== viewerId) markRead();
        })
        .subscribe((status) => {
          setLive(status === 'SUBSCRIBED');
          if (status !== 'SUBSCRIBED') return;
          if (subscribedBefore) router.refresh(); // reconnected: catch up from the server
          subscribedBefore = true;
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

  function send() {
    const text = body;
    if (!text.trim() || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await sendChatMessage({ conversationId, body: text });
      if (!result.ok) {
        setError(result.error);
        if (result.error === 'paused') setLiveCount((current) => Math.max(current, MESSAGE_LIMIT));
        return;
      }
      setArrived((current) => merge(current, [result.message]));
      setLiveCount((current) => Math.max(current, result.messageCount));
      setMaskedNotice(result.message.masked);
      setBody('');
    });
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
          return (
            <li key={m.id} className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'grid max-w-[85%] gap-1 rounded-2xl px-3.5 py-2 text-sm tablet:max-w-[70%]',
                  mine ? 'bg-secondary text-secondary-foreground' : 'bg-muted',
                )}
              >
                {/* In its original language (CLAUDE.md: no translation). */}
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                {m.masked && <p className={cn('text-xs', mine ? 'text-secondary-foreground/80' : 'text-muted-foreground')}>{t('masked')}</p>}
                <time dateTime={m.createdAt} className={cn('text-xs', mine ? 'text-secondary-foreground/80' : 'text-muted-foreground')}>
                  {format.dateTime(new Date(m.createdAt), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </time>
              </div>
            </li>
          );
        })}
      </ol>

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
            <Button type="submit" disabled={pending || !body.trim()} className="h-11 px-6">
              {pending ? t('sending') : t('send')}
            </Button>
          </div>
          <p id={`${id}-hint`} className="text-xs text-muted-foreground">
            {t('originalLanguage')} {t('shortcut')}
          </p>
          {maskedNotice && (
            <p role="status" className="text-sm">
              {t('maskedSent')}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t(`errors.${error}` as 'errors.generic', { max: MAX_MESSAGE_LENGTH })}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
