import type { ReactElement } from 'react';
import type { EmailLocale } from '@/lib/domain/email-rules';
import { testEmail } from './test-email';
import { notificationEmail } from './notification-email';

export interface RenderedEmail {
  subject: string;
  react: ReactElement;
}

interface RenderContext {
  locale: EmailLocale;
  nonProduction: boolean;
  /** NEXT_PUBLIC_SITE_URL of the environment, for links back to the site. */
  siteUrl: string;
}

/**
 * Templates that email_outbox rows can name. Each one receives the recipient's language and
 * the row's props (already formatted data, no secrets). Contract, payment, release, refund
 * and dispute emails are added here as those flows are built.
 */
export const EMAIL_TEMPLATES: Record<string, (ctx: RenderContext, props: Record<string, unknown>) => RenderedEmail> = {
  test: (ctx) => testEmail(ctx.locale, { nonProduction: ctx.nonProduction }),
  notification: (ctx, props) => notificationEmail(ctx, props),
};
