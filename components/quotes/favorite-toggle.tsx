'use client';

import { useOptimistic, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Star } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { setQuoteFavoriteAction } from '@/app/[locale]/(app)/quote-actions';

/**
 * The Client's star on a quote (N7 7c; alcance 114 "marcables como favoritas"). It changes at once
 * and goes back if the server says no. `tone` fits it on the card's dark header or on a light row.
 */
export function FavoriteToggle({ quoteId, favorite, tone = 'light' }: { quoteId: string; favorite: boolean; tone?: 'light' | 'dark' }) {
  const t = useTranslations('Quotes.list');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(favorite);

  function toggle() {
    startTransition(async () => {
      setShown(!shown);
      await setQuoteFavoriteAction(quoteId, !shown);
      router.refresh();
    });
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={pending}
      aria-pressed={shown}
      aria-label={t('favorite')}
      title={t(shown ? 'unfavorite' : 'favorite')}
      className={cn(
        '-my-2 grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        tone === 'dark' ? 'hover:bg-background/10' : 'hover:bg-secondary/60',
      )}
    >
      <Star aria-hidden className={cn('size-5', shown ? 'fill-primary text-primary' : tone === 'dark' ? 'text-background/80' : 'text-muted-foreground')} />
    </button>
  );
}
