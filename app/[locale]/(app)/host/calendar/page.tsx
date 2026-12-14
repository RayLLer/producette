import type { Metadata } from 'next';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getHostCalendar } from '@/lib/server/host-calendar';
import { addDays, calendarDateIn, startOfDayIn } from '@/lib/domain/time-zone';
import { DayGrid } from './day-grid';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ d?: string; l?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HostCalendar.meta' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The Host's unified calendar (N4 part 2; prototype "Calendario"): every listing in one place,
// one color each, a month with marks and a day by half hours in Miami time. Choosing a single
// listing lets the Host block and free half hours by tapping them.
export default async function HostCalendarPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const viewer = await requireOnboardedUser();
  const today = calendarDateIn(new Date());
  const day = sp.d && DATE.test(sp.d) ? sp.d : today;
  const only = sp.l && UUID.test(sp.l) ? sp.l : null;
  const [t, format, cal] = await Promise.all([
    getTranslations('HostCalendar'),
    getFormatter(),
    getHostCalendar(viewer.id, { day, only }),
  ]);
  const selected = only && cal.listings.some((l) => l.id === only) ? only : null;
  const columns = cal.listings.filter((l) => !selected || l.id === selected);
  const color = new Map(cal.listings.map((l) => [l.id, l.color]));
  const href = (next: { d?: string; l?: string | null }) => {
    const q = new URLSearchParams();
    q.set('d', next.d ?? day);
    const l = next.l === undefined ? selected : next.l;
    if (l) q.set('l', l);
    return `/host/calendar?${q.toString()}`;
  };
  const month = day.slice(0, 7);
  const prevMonth = addDays(`${month}-01`, -1).slice(0, 7) + '-01';
  const nextMonth = addDays(`${month}-01`, 32).slice(0, 7) + '-01';
  const dateLabel = (d: string, style: 'long' | 'month') =>
    format.dateTime(startOfDayIn(d), style === 'long' ? { dateStyle: 'full' } : { month: 'long', year: 'numeric' });

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      {cal.listings.length === 0 ? (
        <p className="rounded-lg border bg-card p-5 text-sm">
          {t('empty')}{' '}
          <Link href="/host/listings" className="underline underline-offset-4">
            {t('goToListings')}
          </Link>
        </p>
      ) : (
        <>
          <nav aria-label={t('filterLabel')} className="flex flex-wrap gap-2">
            {[{ id: null as string | null, title: t('all'), color: null as string | null }, ...cal.listings].map((l) => (
              <Link
                key={l.id ?? 'all'}
                href={href({ l: l.id })}
                aria-current={(l.id ?? null) === selected ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm',
                  (l.id ?? null) === selected ? 'border-foreground bg-secondary font-medium' : 'bg-card hover:bg-secondary',
                )}
              >
                {l.color && <span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: l.color }} />}
                <span className="max-w-48 truncate">{l.title}</span>
              </Link>
            ))}
          </nav>

          <section aria-labelledby="month-title" className="grid gap-3 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between gap-2">
              <Link href={href({ d: prevMonth })} className="inline-flex min-h-11 items-center px-2 text-sm underline-offset-4 hover:underline">
                {t('prevMonth')}
              </Link>
              <h2 id="month-title" className="font-semibold capitalize">
                {dateLabel(`${month}-01`, 'month')}
              </h2>
              <Link href={href({ d: nextMonth })} className="inline-flex min-h-11 items-center px-2 text-sm underline-offset-4 hover:underline">
                {t('nextMonth')}
              </Link>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {(['1', '2', '3', '4', '5', '6', '7'] as const).map((w) => (
                <span key={w} className="text-xs font-semibold text-muted-foreground">
                  {t(`weekdaysShort.${w}`)}
                </span>
              ))}
              {cal.month.map((cell, i) =>
                cell.date ? (
                  <Link
                    key={cell.date}
                    href={href({ d: cell.date })}
                    aria-current={cell.date === day ? 'date' : undefined}
                    aria-label={t('dayLabel', {
                      date: dateLabel(cell.date, 'long'),
                      bookings: cell.bookings.length,
                      blocked: cell.blocked ? 'yes' : 'no',
                    })}
                    className={cn(
                      'grid min-h-12 justify-items-center gap-1 rounded-md border py-1.5 text-sm font-semibold',
                      cell.date === day ? 'border-foreground bg-secondary' : 'bg-background',
                      cell.date < today && 'text-muted-foreground',
                    )}
                  >
                    <span>{Number(cell.date.slice(8))}</span>
                    <span className="flex min-h-2 gap-0.5" aria-hidden="true">
                      {cell.bookings.map((id) => (
                        <i key={id} className="size-2 rounded-full" style={{ background: color.get(id) }} />
                      ))}
                      {cell.blocked && <i className="blocked-cell size-2 rounded-full border" />}
                    </span>
                  </Link>
                ) : (
                  <span key={`blank-${i}`} />
                ),
              )}
            </div>
          </section>

          <section aria-labelledby="day-title" className="grid gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="day-title" className="font-semibold first-letter:uppercase">
                {t('dayTitle', { date: dateLabel(day, 'long') })}
              </h2>
              <p className="text-sm text-muted-foreground">{selected ? t('tapToBlock') : t('chooseToBlock')}</p>
            </div>
            <DayGrid
              key={`${day}-${selected ?? 'all'}`}
              columns={columns}
              slots={cal.day.slots}
              initialStates={cal.day.states}
              canToggle={Boolean(selected)}
              nowIso={new Date().toISOString()}
            />
            <p className="text-xs text-muted-foreground">{t('legend')}</p>
          </section>
        </>
      )}
    </div>
  );
}
