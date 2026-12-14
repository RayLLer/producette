'use client';

import { useState } from 'react';
import Form from 'next/form';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { SEARCH_MAX_LENGTH } from '@/lib/domain/explore';

// "Quiero contratar" / "Quiero ofrecer" of the landing (prototype "Inicio"). Hiring is a GET form
// to Explore (works without JavaScript, since it is the default tab); offering links to "Publica
// tu espacio". The "Buscar" button is the only coral button of the page.
export function HeroTabs({ zones, today, maxDate }: { zones: { key: string; name: string }[]; today: string; maxDate: string }) {
  const t = useTranslations('Home.hero');
  const locale = useLocale();
  const [tab, setTab] = useState<'hire' | 'offer'>('hire');

  return (
    <div className="mt-6 grid gap-3">
      <div role="tablist" aria-label={t('tabsLabel')} className="inline-flex w-fit gap-1 rounded-full border bg-card p-1 text-sm">
        {(['hire', 'offer'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            id={`hero-tab-${k}`}
            aria-selected={tab === k}
            aria-controls={`hero-panel-${k}`}
            onClick={() => setTab(k)}
            className={`min-h-9 rounded-full px-4 font-medium ${tab === k ? 'bg-foreground text-background' : 'hover:bg-muted'}`}
          >
            {t(`tabs.${k}`)}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="hero-panel-hire" aria-labelledby="hero-tab-hire" hidden={tab !== 'hire'}>
        <Form
          action={`/${locale}/explore`}
          className="grid gap-3 rounded-lg border bg-card p-3 tablet:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] tablet:items-end"
        >
          <label className="grid gap-1 text-xs font-medium text-muted-foreground tablet:col-span-3">
            {t('search.what')}
            <input
              name="q"
              maxLength={SEARCH_MAX_LENGTH}
              placeholder={t('search.placeholder')}
              autoComplete="off"
              className="h-11 rounded-md border bg-background px-3 text-base text-foreground"
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
            {t('search.where')}
            <select name="zone" defaultValue="" className="h-11 rounded-md border bg-background px-3 text-base text-foreground">
              <option value="">{t('search.anyZone')}</option>
              {zones.map((z) => (
                <option key={z.key} value={z.key}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-medium text-muted-foreground">
            {t('search.when')}
            <input type="date" name="date" min={today} max={maxDate} className="h-11 rounded-md border bg-background px-3 text-base text-foreground" />
          </label>
          <button type="submit" className="h-11 rounded-md bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary/90">
            {t('search.submit')}
          </button>
        </Form>
      </div>

      <div role="tabpanel" id="hero-panel-offer" aria-labelledby="hero-tab-offer" hidden={tab !== 'offer'} className="grid gap-3 tablet:grid-cols-2">
        {(['space', 'service'] as const).map((k) => (
          <Link key={k} href="/become-a-host" className="grid gap-1 rounded-lg border bg-card p-4 hover:bg-muted">
            <span className="font-semibold">{t(`offer.${k}.title`)}</span>
            <span className="text-sm text-muted-foreground">{t(`offer.${k}.body`)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
