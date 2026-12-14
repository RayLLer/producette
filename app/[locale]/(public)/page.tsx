import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ArrowRight, BadgeCheck, FileSignature, ShieldCheck, Star } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { alternatesFor } from '@/lib/seo';
import { appEnv } from '@/lib/app-env';
import { landingData, type LandingTile } from '@/lib/server/explore';
import type { PublicPhoto } from '@/lib/server/public-listings';
import { countFounders, getCurrentFeeSettings } from '@/lib/server/site';
import { FOUNDER_LIMIT, feePercents, foundersLeft } from '@/lib/domain/account-display';
import { showsSampleTestimonials } from '@/lib/domain/landing';
import { PUBLIC_CALENDAR_DAYS, type Locale } from '@/lib/domain/public-listing';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import { ListingCard } from '@/components/explore/listing-card';
import { HeroTabs } from '@/components/landing/hero-tabs';

// Landing (N5 part 3; alcance 46–47; prototype "Inicio"; docs/explorar.md → Landing). Public, no
// session. Catalog from the same data as Explore; sample testimonials only outside production.

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Home.meta' });
  return { title: t('title'), description: t('description'), alternates: alternatesFor('/', locale as 'es' | 'en') };
}

const STEPS = ['s1', 's2', 's3', 's4'] as const;
const TRUST = [
  { key: 'identity', Icon: BadgeCheck },
  { key: 'contract', Icon: FileSignature },
  { key: 'reviews', Icon: Star },
] as const;
const TESTIMONIALS = ['t1', 't2', 't3'] as const;

export default async function HomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [t, data, settings, founders] = await Promise.all([
    getTranslations('Home'),
    landingData(locale as Locale),
    getCurrentFeeSettings(),
    countFounders(),
  ]);
  const rates = feePercents(settings);
  const left = foundersLeft(founders);
  const today = calendarDateIn(new Date());
  const collage = data.featured.filter((c) => c.cover).slice(0, 3);

  return (
    <main>
      <section
        className={`mx-auto grid max-w-6xl gap-10 px-4 py-10 tablet:px-6 desktop:py-16 ${collage.length === 3 ? 'desktop:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] desktop:items-center' : ''}`}
      >
        <div className="min-w-0 max-w-3xl">
          <p className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-semibold">
            <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
            {t('hero.campaign')}
          </p>
          <h1 className="mt-4 text-4xl font-bold tracking-tight tablet:text-5xl">
            {t('hero.title')} <span className="text-muted-foreground">{t('hero.titleAccent')}</span>
          </h1>
          <p className="mt-4 max-w-[52ch] text-lg leading-7 text-muted-foreground">{t('hero.lede')}</p>
          <HeroTabs zones={data.zones} today={today} maxDate={addDays(today, PUBLIC_CALENDAR_DAYS)} />
          <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <li>{t.rich('hero.fees.host', { b: (c) => <b>{c}</b>, rate: rates.hostFee })}</li>
            <li>{t.rich('hero.fees.client', { b: (c) => <b>{c}</b>, rate: rates.clientFee })}</li>
            <li>{t.rich('hero.fees.founder', { b: (c) => <b>{c}</b>, rate: rates.founderFee })}</li>
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">{t('hero.bilingual')}</p>
        </div>

        {/* Photos of the best listings; without three, the hero stays text only (the trust points come below). */}
        {collage.length === 3 && (
          <div className="grid grid-cols-2 gap-3" aria-hidden="true">
            {collage.map((c, i) => (
              <Photo key={c.id} photo={c.cover!} label={c.typeName} className={i === 0 ? 'row-span-2 aspect-3/4 h-full' : 'aspect-4/3'} />
            ))}
          </div>
        )}
      </section>

      <Section title={t('categories.title')} subtitle={t('categories.subtitle')} more={{ href: '/explore', label: t('categories.all') }}>
        {data.tiles.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 tablet:grid-cols-3 desktop:grid-cols-4">
            {data.tiles.map((tile) => (
              <li key={tile.key}>
                <Tile tile={tile} count={t(tile.kind === 'location' ? 'categories.spaces' : 'categories.services', { count: tile.count })} />
              </li>
            ))}
          </ul>
        )}
        <nav aria-label={t('categories.linksLabel')} className="mt-5 grid gap-3 text-sm">
          {(['location', 'service'] as const).map((kind) => (
            <div key={kind} className="flex flex-wrap items-center gap-2">
              <span className="mr-1 font-medium">{t(kind === 'location' ? 'categories.locations' : 'categories.servicesTitle')}</span>
              {data.types
                .filter((type) => type.kind === kind)
                .map((type) => (
                  <Link key={type.key} href={`/miami/${type.slug}`} className="inline-flex min-h-9 items-center rounded-full border bg-card px-3 hover:bg-muted">
                    {type.name}
                  </Link>
                ))}
            </div>
          ))}
        </nav>
      </Section>

      {data.featured.length > 0 && (
        <Section title={t('featured.title')} more={{ href: '/explore', label: t('featured.all') }}>
          <ul className="grid gap-4 tablet:grid-cols-2 desktop:grid-cols-4">
            {data.featured.map((card) => (
              <li key={card.id} className="flex">
                <ListingCard card={card} rate="hour" date={null} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={t('how.title')} more={{ href: '/how-it-works', label: t('how.more') }}>
        <ol className="grid gap-4 tablet:grid-cols-2 desktop:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s} className="rounded-lg border bg-card p-5">
              <span className="grid size-8 place-items-center rounded-full bg-secondary text-sm font-bold text-secondary-foreground">{i + 1}</span>
              <h3 className="mt-3 font-semibold">{t(`how.${s}.title`)}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{t(`how.${s}.body`, rates)}</p>
            </li>
          ))}
        </ol>
      </Section>

      <section className="mx-auto max-w-6xl px-4 py-8 tablet:px-6">
        <div className="grid gap-6 rounded-2xl bg-foreground p-6 text-background tablet:p-10 desktop:grid-cols-2">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full bg-protect px-3 py-1 text-xs font-semibold text-white">
              <ShieldCheck className="size-4" aria-hidden="true" />
              {t('protected.badge')}
            </p>
            <h2 className="mt-3 text-2xl font-bold tablet:text-3xl">{t('protected.title')}</h2>
            <p className="mt-3 opacity-80">{t('protected.body', rates)}</p>
          </div>
          <ul className="grid gap-3">
            {TRUST.map(({ key, Icon }) => (
              <li key={key} className="flex gap-3 rounded-xl bg-white/10 p-4">
                <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{t(`trust.${key}.title`)}</p>
                  <p className="text-sm opacity-80">{t(`trust.${key}.body`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {showsSampleTestimonials(appEnv) && (
        <Section title={t('testimonials.title')} subtitle={t('testimonials.sampleNote')}>
          <ul className="grid gap-4 desktop:grid-cols-3">
            {TESTIMONIALS.map((k) => (
              <li key={k} className="grid gap-3 rounded-lg border bg-card p-5">
                <span className="text-rating" aria-label={t('testimonials.stars')}>
                  ★★★★★
                </span>
                <p className="leading-7">{t(`testimonials.${k}.quote`)}</p>
                <p className="text-sm">
                  <b>{t(`testimonials.${k}.name`)}</b>
                  <span className="block text-muted-foreground">{t(`testimonials.${k}.role`)}</span>
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <section className="mx-auto max-w-6xl px-4 pb-16 pt-8 tablet:px-6">
        <div className="grid gap-6 rounded-2xl border bg-card p-6 tablet:p-10 desktop:grid-cols-[minmax(0,1fr)_auto] desktop:items-center">
          <div>
            <p className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground">
              <span aria-hidden="true" className="text-rating">
                ★
              </span>
              {t('founders.badge')}
            </p>
            <h2 className="mt-3 text-2xl font-bold tablet:text-3xl">{t('founders.title')}</h2>
            <p className="mt-2 max-w-[60ch] text-muted-foreground">{t('founders.body', { limit: FOUNDER_LIMIT, rate: rates.founderFee })}</p>
          </div>
          <div className="grid justify-items-start gap-3">
            <p className="text-4xl font-bold">
              {founders}
              <span className="text-lg font-medium text-muted-foreground"> {t('founders.taken', { limit: FOUNDER_LIMIT })}</span>
            </p>
            {left > 0 && <p className="text-sm text-muted-foreground">{t('founders.left', { left })}</p>}
            <Link href="/become-a-host" className="inline-flex h-11 items-center rounded-md bg-foreground px-5 text-sm font-semibold text-background">
              {t('founders.cta')}
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

function Section({
  title,
  subtitle,
  more,
  children,
}: {
  title: string;
  subtitle?: string;
  more?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className="mx-auto max-w-6xl px-4 py-8 tablet:px-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold tablet:text-3xl">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {more && (
          <Link href={more.href} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">
            {more.label}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Photo({ photo, label, className }: { photo: PublicPhoto; label: string; className?: string }) {
  return (
    <div className={`relative overflow-hidden rounded-xl bg-muted ${className ?? ''}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.src[800]} alt="" width={photo.width} height={photo.height} className="h-full w-full object-cover" />
      <span className="absolute bottom-2 left-2 rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium">{label}</span>
    </div>
  );
}

function Tile({ tile, count }: { tile: LandingTile; count: string }) {
  return (
    <Link href={`/miami/${tile.slug}`} className="group grid overflow-hidden rounded-lg border bg-card">
      <div className="aspect-4/3 bg-muted">
        {tile.cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={tile.cover.src[400]} alt="" width={tile.cover.width} height={tile.cover.height} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.02]" />
        )}
      </div>
      <div className="p-3">
        <p className="font-semibold">{tile.name}</p>
        <p className="text-sm text-muted-foreground">{count}</p>
      </div>
    </Link>
  );
}
