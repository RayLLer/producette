import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ShieldCheck } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import type { Viewer } from '@/lib/server/auth';
import { getConversation, type ChatSide } from '@/lib/server/chat';
import { listConversationRequests } from '@/lib/server/booking-requests';
import { listQuoteCards } from '@/lib/server/quotes';
import { RequestItem } from '@/components/requests/request-item';
import { IdentityBadge } from '@/components/site/identity-badge';
import { ChatThread } from './chat-thread';

/**
 * One conversation, as the Client (/account/messages/[id]) or the Host (/host/messages/[id]) sees
 * it: who it is with, the protection banner, the requests of the pair as cards and the chat.
 */
export async function ConversationView({ viewer, id, side, locale }: { viewer: Viewer; id: string; side: ChatSide; locale: 'es' | 'en' }) {
  const conversation = await getConversation(viewer, id, side);
  if (!conversation) notFound();
  const [t, requests, quoteCards] = await Promise.all([
    getTranslations('Chat'),
    listConversationRequests(viewer, side, id, locale),
    listQuoteCards(viewer, side, id),
  ]);
  const name = conversation.other.name ?? t('unnamed');
  const base = side === 'client' ? '/account' : '/host';

  return (
    <div className="grid gap-5">
      <Link href={`${base}/messages`} className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header className="flex items-center gap-3">
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-secondary font-semibold text-secondary-foreground">
          {conversation.other.initials}
        </span>
        <div className="grid min-w-0 justify-items-start gap-1">
          <h1 className="truncate text-xl font-bold tablet:text-2xl">{t('title', { name })}</h1>
          <IdentityBadge verified={conversation.other.identityVerified} />
        </div>
      </header>

      <div className="flex gap-3 rounded-lg bg-protect/10 p-4 text-sm">
        <ShieldCheck className="size-5 shrink-0 text-protect" aria-hidden="true" />
        <div>
          <p className="font-semibold text-protect">{t('protection.title')}</p>
          <p className="mt-1">{t('protection.body')}</p>
        </div>
      </div>

      {requests.length > 0 && (
        <details className="group rounded-lg border bg-card" open={requests.some((r) => r.status === 'open')}>
          <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">
            {t('requestsTitle', { count: requests.length })}
          </summary>
          <div className="grid gap-3 border-t p-3">
            {requests.map((r) => (
              <RequestItem key={r.id} request={r} side={side} titleHref={`/listings/${r.listingId}`}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {side === 'host' && r.canClose && (
                    <Link href={`/host/quotes/new?request=${r.id}`} className="text-sm font-medium underline underline-offset-4">
                      {t('quoteRequest')}
                    </Link>
                  )}
                  <Link
                    href={side === 'host' ? `/host/requests/${r.id}` : '/account/requests'}
                    className="text-sm font-medium underline underline-offset-4"
                  >
                    {t('seeRequests')}
                  </Link>
                </div>
              </RequestItem>
            ))}
          </div>
        </details>
      )}

      <ChatThread
        conversationId={conversation.id}
        viewerId={viewer.id}
        side={side}
        initialMessages={conversation.messages}
        initialCount={conversation.messageCount}
        available={conversation.other.available}
        quoteCards={quoteCards}
      />
    </div>
  );
}
