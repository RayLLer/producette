import { Button, Heading, Text } from '@react-email/components';
import { createTranslator } from 'next-intl';
import es from '@/messages/es.json';
import en from '@/messages/en.json';
import type { EmailLocale } from '@/lib/domain/email-rules';
import { isNotificationKind, notificationLink } from '@/lib/domain/notifications';
import { brand, EmailLayout } from './components/email-layout';
import { emailTranslator } from './i18n';

// Email copy of a notification: same title and body as the bell (messages → Notifications),
// in the recipient's language, with one coral button (black text) back to the site.
export function notificationEmail(
  ctx: { locale: EmailLocale; nonProduction: boolean; siteUrl: string },
  props: { kind?: unknown; params?: unknown; link?: unknown },
) {
  if (!isNotificationKind(props.kind)) throw new Error('unknown_notification_kind');
  const kind = props.kind;
  const params = (props.params ?? {}) as Record<string, string | number>;
  const link = notificationLink(typeof props.link === 'string' ? props.link : null) ?? '/notifications';

  const tn = createTranslator({ locale: ctx.locale, messages: ctx.locale === 'en' ? en : es, namespace: 'Notifications' });
  const te = emailTranslator(ctx.locale);
  const title = tn(`kinds.${kind}.title`, params);
  const body = tn(`kinds.${kind}.body`, params);
  const href = `${ctx.siteUrl.replace(/\/$/, '')}/${ctx.locale}${link === '/' ? '' : link}`;

  return {
    subject: title,
    react: (
      <EmailLayout locale={ctx.locale} preview={body} showNonProductionNotice={ctx.nonProduction}>
        <Heading as="h1" style={{ color: brand.ink, fontSize: 20, margin: '0 0 12px' }}>
          {title}
        </Heading>
        <Text style={{ color: brand.ink, fontSize: 15, lineHeight: '22px' }}>{body}</Text>
        <Button
          href={href}
          style={{
            backgroundColor: brand.coral,
            color: brand.ink,
            borderRadius: 8,
            fontSize: 15,
            fontWeight: 600,
            padding: '12px 20px',
          }}
        >
          {te('notification.cta')}
        </Button>
        <Text style={{ color: brand.muted, fontSize: 12, marginTop: 24 }}>{te('notification.reason')}</Text>
      </EmailLayout>
    ),
  };
}
