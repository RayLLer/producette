import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { formatUsd } from '@/lib/format';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getContractView } from '@/lib/server/contracts';
import type { ContractStatus } from '@/lib/domain/contracts';
import { ContractLive } from '@/components/contracts/contract-live';
import { SignContractForm } from '@/components/contracts/sign-form';

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Contracts' });
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

const BADGE: Record<ContractStatus, string> = {
  awaiting_host: 'bg-primary/15 text-coral-text',
  awaiting_client: 'bg-primary/15 text-coral-text',
  awaiting_payment: 'bg-primary/15 text-coral-text',
  paid: 'bg-foreground text-background',
  expired: 'bg-muted text-muted-foreground',
};

// A contract for its two parties (N8 8a; alcance 130-135). Common page: it does not change the
// active mode. It shows the booking, the amounts each side sees (the Client never the Host's
// commission), the PDF with its SHA-256, the signatures and, on the Host's turn, "Firmar y
// aceptar". The Client's "Firmar y pagar" arrives with the payment (8b).
export default async function ContractPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) notFound();
  const viewer = await requireOnboardedUser();
  const c = await getContractView(viewer, parsed.data);
  if (!c) notFound();
  const [t, tq, format] = await Promise.all([getTranslations('Contracts'), getTranslations('Quotes'), getFormatter()]);
  const money = (cents: number) => formatUsd(cents, locale);
  const when = (iso: string) => format.dateTime(new Date(iso), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const start = new Date(c.startsAt);
  const hours = Math.round((new Date(c.endsAt).getTime() - start.getTime()) / 3_600_000);
  const deadline = c.status === 'awaiting_host' ? c.hostSignDueAt : c.expiresAt;
  const chat = c.side === 'client' ? `/account/messages/${c.conversationId}` : `/host/messages/${c.conversationId}`;
  const signatureOf = (party: 'client' | 'host') => c.signatures.find((s) => s.party === party);

  return (
    <main className="mx-auto grid max-w-4xl gap-6 px-4 py-8 tablet:px-6 desktop:py-12">
      <ContractLive conversationId={c.conversationId} />
      <Link href={chat} className="justify-self-start text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header className="grid gap-2">
        <p className="font-mono text-xs text-muted-foreground">#{c.id.slice(0, 8).toUpperCase()}</p>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', BADGE[c.status])}>{t(`status.${c.status}`)}</span>
        </div>
        <p role="status" className="text-sm">
          {t(`turn.${c.side}.${c.status}`, { date: when(deadline) })}
        </p>
      </header>

      <div className="grid gap-6 desktop:grid-cols-[1fr_340px] desktop:items-start">
        <div className="grid gap-6">
          <section aria-labelledby="booking-title" className="grid gap-3 rounded-lg border bg-card p-5 text-sm">
            <h2 id="booking-title" className="text-base font-semibold">
              {t('booking')}
            </h2>
            {/* The Host's words, in their language (CLAUDE.md: no translation). */}
            <p className="text-base font-semibold">{c.title}</p>
            <dl className="grid gap-1.5">
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-muted-foreground">{t('listing')}</dt>
                <dd>
                  <Link href={`/listings/${c.listingId}`} className="underline-offset-4 hover:underline">
                    {c.listingTitle}
                  </Link>
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-muted-foreground">{t('when')}</dt>
                <dd>
                  {format.dateTime(start, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}
                  {' · '}
                  {tq('form.hoursCount', { count: hours })}
                </dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-muted-foreground">{t(c.side === 'client' ? 'host' : 'client')}</dt>
                <dd>{c.otherName ?? t('unnamed')}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt className="text-muted-foreground">{t('languageLabel')}</dt>
                <dd>{t(`language.${c.language}`)}</dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="amounts-title" className="grid gap-3 rounded-lg border bg-card p-5 text-sm">
            <h2 id="amounts-title" className="text-base font-semibold">
              {t('amounts')}
            </h2>
            <dl className="grid gap-1.5">
              <div className="flex justify-between gap-3">
                <dt>{tq('amounts.price')}</dt>
                <dd>{money(c.priceCents)}</dd>
              </div>
              {c.host ? (
                <>
                  <div className="flex justify-between gap-3 text-muted-foreground">
                    <dt>{tq('amounts.commission', { percent: c.host.platformBps / 100 })}</dt>
                    <dd>−{money(c.host.platformFeeCents)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 text-base font-semibold">
                    <dt>{tq('amounts.net')}</dt>
                    <dd>{money(c.host.hostNetCents)}</dd>
                  </div>
                  <p className="text-xs text-muted-foreground">{tq('card.clientPays', { total: money(c.clientTotalCents) })}</p>
                </>
              ) : (
                <>
                  <div className="flex justify-between gap-3 text-muted-foreground">
                    <dt>{tq('amounts.protection')}</dt>
                    <dd>{money(c.clientFeeCents)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 text-base font-semibold">
                    <dt>{tq('amounts.clientTotal')}</dt>
                    <dd>{money(c.clientTotalCents)}</dd>
                  </div>
                </>
              )}
            </dl>
          </section>

          <section aria-labelledby="pdf-title" className="grid gap-3 rounded-lg border bg-card p-5 text-sm">
            <h2 id="pdf-title" className="text-base font-semibold">
              {t('pdf.title')}
            </h2>
            {c.sha256 ? (
              <>
                {/* A route handler, not a page: a plain link (it redirects to a short signed URL). */}
                <a
                  href={`/api/contracts/${c.id}`}
                  className="inline-flex min-h-11 items-center justify-self-start rounded-md border px-4 font-medium hover:bg-secondary/40"
                >
                  {t('pdf.download')}
                </a>
                <p className="text-xs text-muted-foreground">
                  {t('pdf.hash')} <code className="break-all font-mono">{c.sha256}</code>
                </p>
                <p className="text-xs text-muted-foreground">{t('pdf.version', { version: c.templateVersion })}</p>
              </>
            ) : (
              <p className="text-muted-foreground">{c.status === 'expired' ? t('pdf.none') : t('pdf.preparing')}</p>
            )}
          </section>
        </div>

        <div className="grid gap-6">
          <section aria-labelledby="signatures-title" className="grid gap-3 rounded-lg border bg-card p-5 text-sm">
            <h2 id="signatures-title" className="text-base font-semibold">
              {t('signatures.title')}
            </h2>
            <ul className="grid gap-3">
              {(['host', 'client'] as const).map((party) => {
                const s = signatureOf(party);
                return (
                  <li key={party} className="grid gap-0.5">
                    <span className="font-medium">{t(`signatures.${party}`)}</span>
                    {s ? (
                      <>
                        <span>{s.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {t(s.instant ? 'signatures.signedInstant' : 'signatures.signed', { date: when(s.signedAt) })}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">{t('signatures.pending')}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {c.canSign && <SignContractForm contractId={c.id} />}
          {c.needsIdentity && (
            <section className="grid gap-3 rounded-lg border bg-card p-5 text-sm">
              <p>{t('needsIdentity')}</p>
              <Link
                href="/account/verification"
                className="inline-flex min-h-11 items-center justify-self-start rounded-md border px-4 font-medium hover:bg-secondary/40"
              >
                {t('verify')}
              </Link>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
