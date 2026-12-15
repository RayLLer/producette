import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { getBlockedConversation } from '@/lib/server/chat';
import { ReviewForm } from '../review-form';

export const metadata: Metadata = { title: 'Mensajes bloqueados · Panel · Producette' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The blocks of one conversation: the original text next to what the two people saw. Only the
// blocked messages, never the rest of the chat. Admin and soporte mark them reviewed with a note.
export default async function BlockedConversationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole(['admin', 'soporte']);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [conversation, t, format] = await Promise.all([getBlockedConversation(id), getTranslations('Admin.blocked'), getFormatter()]);
  if (!conversation) notFound();
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="grid gap-6">
      <Link href="/admin/messages" className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">
          {t('pair', { client: conversation.clientName ?? t('noName'), host: conversation.hostName ?? t('noName') })}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('blockCount', { count: conversation.blocks.length })}. {t('onlyBlocked')}
        </p>
      </header>

      <div className="grid gap-6 desktop:grid-cols-[1fr_320px] desktop:items-start">
        <ul className="grid gap-3">
          {conversation.blocks.map((b) => (
            <li key={b.id} className="grid gap-2 rounded-lg border bg-card p-4 text-sm">
              <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {t(`sender.${b.sender}`)} · {date(b.createdAt)} · {b.kinds.map((k) => t(`kinds.${k}`)).join(', ')}
                </span>
                <span className="rounded-full bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">
                  {b.reviewedAt ? t('reviewedOn', { date: date(b.reviewedAt) }) : t('pending')}
                </span>
              </p>
              <div className="grid gap-1">
                <p className="text-xs font-medium">{t('original')}</p>
                <p className="whitespace-pre-wrap break-words">{b.originalBody}</p>
              </div>
              <div className="grid gap-1 border-t pt-2">
                <p className="text-xs font-medium">{t('shown')}</p>
                <p className="whitespace-pre-wrap break-words text-muted-foreground">{b.shownBody}</p>
              </div>
            </li>
          ))}
        </ul>

        <section aria-labelledby="review-title" className="grid gap-3 rounded-lg border bg-card p-5">
          <h2 id="review-title" className="font-semibold">
            {t('review.title')}
          </h2>
          <ReviewForm conversationId={conversation.id} canReview={conversation.canReview} />
        </section>
      </div>
    </div>
  );
}
