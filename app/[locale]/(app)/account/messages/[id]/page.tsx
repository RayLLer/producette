import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { ConversationView } from '@/components/chat/conversation-view';

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Chat.client' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// One conversation, as its Client (N6 part 2a). Someone else's conversation is a 404.
export default async function ClientConversationPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) notFound();
  const viewer = await requireOnboardedUser();
  return <ConversationView viewer={viewer} id={parsed.data} side="client" locale={locale as 'es' | 'en'} />;
}
