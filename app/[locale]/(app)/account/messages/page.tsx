import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { ConversationList } from '@/components/chat/conversation-list';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Chat.client' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Messages in Modo Cliente (N6 part 2a): the conversations where the viewer is the Client.
export default async function ClientMessagesPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  return <ConversationList viewer={viewer} side="client" />;
}
