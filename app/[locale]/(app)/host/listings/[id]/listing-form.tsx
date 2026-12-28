'use client';

import { useActionState, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LocationPinMapLazy } from '@/components/map/location-pin-map-lazy';
import { centsToDollarsInput } from '@/lib/domain/listings';
import type { LatLng } from '@/lib/domain/approximate-area';
import type { MyListing } from '@/lib/server/listings';
import { saveListing, type ListingFormResult } from '../actions';
import { ScheduleEditor } from './schedule-editor';

type Locale = 'es' | 'en';
type TextKey = keyof MyListing['texts'];
const suffix = (l: Locale) => (l === 'es' ? 'Es' : 'En');
const other = (l: Locale): Locale => (l === 'es' ? 'en' : 'es');

/** Edit form of a draft. Server-side validation is the source of truth; errors come back as keys. */
export function ListingForm({
  listing,
  features,
  zones,
  saveSecondary = false,
  live = false,
  instantConsent = false,
}: {
  listing: MyListing;
  features: { key: string; group: 'amenity' | 'equipment'; name: string }[];
  zones: { key: string; name: string }[];
  /** When the listing can be sent to review, that button is the coral one. */
  saveSecondary?: boolean;
  /** Published or paused: say what was saved at once and what waits for review. */
  live?: boolean;
  /** The Host already accepted the current contract template for Reserva Inmediata (N8). */
  instantConsent?: boolean;
}) {
  const t = useTranslations('HostListings');
  const [state, action] = useActionState<ListingFormResult | null, FormData>(saveListing, null);
  const [primary, setPrimary] = useState<Locale>(listing.primaryLocale);
  const [allMiami, setAllMiami] = useState(listing.coversAllMiami);
  const [pin, setPin] = useState<LatLng | null>(listing.location ? { lat: listing.location.lat, lng: listing.location.lng } : null);
  const onPin = useCallback((p: LatLng) => setPin(p), []);
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const err = (key?: string) => (key ? t(`errors.${key}` as 'errors.generic') : undefined);
  const isLocation = listing.kind === 'location';

  // A pair of fields (primary language visible, the other one inside "optional version").
  const bilingual = (base: 'title' | 'description' | 'rules' | 'extras' | 'parking' | 'loadingAccess', opts: { label: string; hint?: string; multiline?: boolean; max: number }) => {
    const primaryKey = `${base}${suffix(primary)}` as TextKey;
    const otherKey = `${base}${suffix(other(primary))}` as TextKey;
    const Control = opts.multiline ? TextArea : TextInput;
    return (
      <div className="grid gap-2" key={`${base}-${primary}`}>
        <Field id={primaryKey} label={opts.label} hint={opts.hint} error={err(errors[primaryKey])}>
          <Control id={primaryKey} name={primaryKey} defaultValue={listing.texts[primaryKey] ?? ''} max={opts.max} />
        </Field>
        <details className="rounded-md border border-dashed px-3">
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground">
            {t('form.otherLanguage', { language: t(`form.languages.${other(primary)}`) })}
          </summary>
          <div className="pb-3">
            <Field
              id={otherKey}
              label={t('form.labelInLanguage', { label: opts.label, language: t(`form.languages.${other(primary)}`) })}
              error={err(errors[otherKey])}
            >
              <Control id={otherKey} name={otherKey} defaultValue={listing.texts[otherKey] ?? ''} max={opts.max} />
            </Field>
          </div>
        </details>
      </div>
    );
  };

  return (
    <form action={action} className="grid gap-6" noValidate>
      <input type="hidden" name="id" value={listing.id} />

      <Section title={t('form.sections.texts')}>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{t('form.primaryLocale')}</legend>
          <div className="flex flex-wrap gap-4">
            {(['es', 'en'] as const).map((l) => (
              <label key={l} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="radio" name="primaryLocale" value={l} checked={primary === l} onChange={() => setPrimary(l)} className="size-4" />
                {t(`form.languages.${l}`)}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t('form.primaryLocaleHint')}</p>
        </fieldset>
        {bilingual('title', { label: t('form.title'), max: 80 })}
        {bilingual('description', { label: t('form.description'), multiline: true, max: 4000 })}
      </Section>

      <Section title={t('form.sections.price')}>
        <div className="grid gap-4 tablet:grid-cols-2">
          <Field id="hourlyPrice" label={t('form.hourlyPrice')} error={err(errors.hourlyPrice)}>
            <Input id="hourlyPrice" name="hourlyPrice" inputMode="decimal" defaultValue={centsToDollarsInput(listing.hourlyPriceCents)} />
          </Field>
          <Field id="minHours" label={t('form.minHours')} error={err(errors.minHours)}>
            <Input id="minHours" name="minHours" inputMode="numeric" defaultValue={listing.minHours ?? ''} />
          </Field>
          <Field id="dailyPrice" label={t('form.dailyPrice')} error={err(errors.dailyPrice)}>
            <Input id="dailyPrice" name="dailyPrice" inputMode="decimal" defaultValue={centsToDollarsInput(listing.dailyPriceCents)} />
          </Field>
          <Field id="overtimePrice" label={t('form.overtimePrice')} error={err(errors.overtimePrice)}>
            <Input id="overtimePrice" name="overtimePrice" inputMode="decimal" defaultValue={centsToDollarsInput(listing.overtimeHourlyCents)} />
          </Field>
          {isLocation && (
            <Field id="cleaningFee" label={t('form.cleaningFee')} error={err(errors.cleaningFee)}>
              <Input id="cleaningFee" name="cleaningFee" inputMode="decimal" defaultValue={centsToDollarsInput(listing.cleaningFeeCents)} />
            </Field>
          )}
        </div>
      </Section>

      <Section title={t('form.sections.details')}>
        {isLocation && (
          <Field id="capacity" label={t('form.capacity')} error={err(errors.capacity)}>
            <Input id="capacity" name="capacity" inputMode="numeric" defaultValue={listing.capacity ?? ''} className="max-w-40" />
          </Field>
        )}
        {bilingual('rules', { label: t('form.rules'), hint: t('form.rulesHint'), multiline: true, max: 2000 })}
        {isLocation && bilingual('parking', { label: t('form.parking'), hint: t('form.parkingHint'), max: 200 })}
        {isLocation && bilingual('loadingAccess', { label: t('form.loadingAccess'), hint: t('form.loadingAccessHint'), max: 200 })}
      </Section>

      <Section title={t('form.sections.included')}>
        {(['amenity', 'equipment'] as const).map((group) => {
          const options = features.filter((f) => f.group === group);
          if (options.length === 0) return null;
          return (
            <fieldset key={group} className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{group === 'amenity' ? t('form.amenities') : t('form.equipment')}</legend>
              <div className="grid gap-x-4 tablet:grid-cols-2 desktop:grid-cols-3">
                {options.map((f) => (
                  <label key={f.key} className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" name="features" value={f.key} defaultChecked={listing.featureKeys.includes(f.key)} className="size-4" />
                    {f.name}
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
        {bilingual('extras', { label: t('form.extras'), hint: t('form.extrasHint'), max: 500 })}
      </Section>

      {isLocation ? (
        <Section title={t('form.sections.location')}>
          <Field id="zoneKey" label={t('form.zone')} hint={t('form.zoneHint')} error={err(errors.zone)}>
            <select id="zoneKey" name="zoneKey" defaultValue={listing.zoneKey ?? ''} className="h-11 rounded-md border bg-background px-3 text-sm">
              <option value="">{t('form.zonePlaceholder')}</option>
              {zones.map((z) => (
                <option key={z.key} value={z.key}>
                  {z.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="address" label={t('form.address')} hint={t('form.addressHint')} error={err(errors.address)}>
            <Input id="address" name="address" maxLength={300} autoComplete="street-address" defaultValue={listing.location?.address ?? ''} />
          </Field>
          <div className="grid gap-2">
            <p className="text-sm font-medium">{t('form.pin')}</p>
            <p className="text-xs text-muted-foreground">{t('form.pinHint')}</p>
            <LocationPinMapLazy
              value={pin}
              onChange={onPin}
              label={t('map.label')}
              unavailableLabel={t('map.unavailable')}
              className="h-72 w-full overflow-hidden rounded-lg border tablet:h-96"
            />
            <p role="status" className="text-sm">
              {pin ? t('form.pinSet') : t('form.pinMissing')}
            </p>
            {errors.pin && (
              <p role="alert" className="text-sm text-destructive">
                {err(errors.pin)}
              </p>
            )}
            <details className="rounded-md border border-dashed px-3">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground">{t('form.pinManual')}</summary>
              <div className="grid gap-3 pb-3 tablet:grid-cols-2">
                <Field id="lat" label={t('form.lat')}>
                  <Input
                    id="lat"
                    inputMode="decimal"
                    value={pin?.lat ?? ''}
                    onChange={(e) => {
                      const lat = Number(e.target.value);
                      if (Number.isFinite(lat)) setPin({ lat, lng: pin?.lng ?? 0 });
                    }}
                  />
                </Field>
                <Field id="lng" label={t('form.lng')}>
                  <Input
                    id="lng"
                    inputMode="decimal"
                    value={pin?.lng ?? ''}
                    onChange={(e) => {
                      const lng = Number(e.target.value);
                      if (Number.isFinite(lng)) setPin({ lat: pin?.lat ?? 0, lng });
                    }}
                  />
                </Field>
              </div>
            </details>
            <input type="hidden" name="lat" value={pin?.lat ?? ''} />
            <input type="hidden" name="lng" value={pin?.lng ?? ''} />
          </div>
        </Section>
      ) : (
        <Section title={t('form.sections.zones')}>
          <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
            <input type="checkbox" name="coversAllMiami" checked={allMiami} onChange={(e) => setAllMiami(e.target.checked)} className="size-4" />
            {t('form.allMiami')}
          </label>
          {!allMiami && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm text-muted-foreground">{t('form.serviceZonesHint')}</legend>
              <div className="grid gap-x-4 tablet:grid-cols-2 desktop:grid-cols-3">
                {zones.map((z) => (
                  <label key={z.key} className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" name="serviceZones" value={z.key} defaultChecked={listing.serviceZones.includes(z.key)} className="size-4" />
                    {z.name}
                  </label>
                ))}
              </div>
              {errors.zone && <p role="alert" className="text-sm text-destructive">{err(errors.zone)}</p>}
            </fieldset>
          )}
        </Section>
      )}

      <Section title={t('form.sections.schedule')}>
        <ScheduleEditor initial={listing.weeklyHours} initialBuffer={listing.bufferMinutes} error={errors.hours} />
      </Section>

      <Section title={t('form.sections.booking')}>
        <InstantBookField initial={listing.instantBook} consented={instantConsent} error={err(errors.instantConsent)} />
        {isLocation && <Check name="hasFilmingPermits" label={t('form.hasFilmingPermits')} checked={listing.hasFilmingPermits} />}
        <Check name="requiresCoi" label={t('form.requiresCoi')} checked={listing.requiresCoi} />
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <Submit label={live ? t('changes.save') : t('form.save')} pendingLabel={t('form.saving')} secondary={saveSecondary} />
        <p role="status" aria-live="polite" className="text-sm">
          {state?.ok && (live ? (state.pendingReview ? t('changes.savedPending') : t('changes.savedLive')) : t('form.saved'))}
          {state && !state.ok && (state.formError ? <span className="text-destructive">{err(state.formError)}</span> : null)}
        </p>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 rounded-lg border bg-card p-5">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function TextInput({ id, name, defaultValue, max }: { id: string; name: string; defaultValue: string; max: number }) {
  return <Input id={id} name={name} defaultValue={defaultValue} maxLength={max} />;
}

function TextArea({ id, name, defaultValue, max }: { id: string; name: string; defaultValue: string; max: number }) {
  return (
    <textarea
      id={id}
      name={name}
      defaultValue={defaultValue}
      maxLength={max}
      rows={5}
      className="min-h-28 rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    />
  );
}

function Check({ name, label, hint, checked }: { name: string; label: string; hint?: string; checked: boolean }) {
  return (
    <label className="flex min-h-11 items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5 size-4" />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

/**
 * Reserva Inmediata (N7 7c) and its advance signature (N8; decision of 2026-12-28): turning it on
 * without having accepted the current contract template asks for the Host's full name and their
 * "I accept"; the server records it with the IP and the browser.
 */
function InstantBookField({ initial, consented, error }: { initial: boolean; consented: boolean; error?: string }) {
  const t = useTranslations('HostListings.form');
  const [on, setOn] = useState(initial);
  const box = useRef<HTMLInputElement>(null);
  // React resets the form after each submit, also when the server answers with an error. The
  // choice lives in state and is sent by the hidden input; the reset only touches the box itself,
  // so it's set back right after.
  useEffect(() => {
    const form = box.current?.form;
    if (!form) return;
    const resync = () => requestAnimationFrame(() => {
      if (box.current) box.current.checked = on;
    });
    form.addEventListener('reset', resync);
    return () => form.removeEventListener('reset', resync);
  }, [on]);
  return (
    <div className="grid gap-3">
      {on && <input type="hidden" name="instantBook" value="on" />}
      <label className="flex min-h-11 items-start gap-2 text-sm">
        <input ref={box} type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-0.5 size-4" />
        <span>
          <span className="font-medium">{t('instantBook')}</span>
          <span className="block text-xs text-muted-foreground">{t('instantBookHint')}</span>
        </span>
      </label>
      {on && !consented && (
        <fieldset className="grid gap-3 rounded-md border border-dashed p-3 text-sm" aria-describedby={error ? 'instant-consent-error' : undefined}>
          <legend className="px-1 font-medium">{t('instantConsent.title')}</legend>
          <p>
            {t.rich('instantConsent.text', {
              link: (chunks) => (
                <Link href="/legal/contract" target="_blank" rel="noopener" className="underline underline-offset-4">
                  {chunks}
                </Link>
              ),
            })}
          </p>
          <div className="grid gap-1.5">
            <Label htmlFor="instantConsentName">{t('instantConsent.name')}</Label>
            <Input id="instantConsentName" name="instantConsentName" autoComplete="name" maxLength={120} className="h-11" />
            <p className="text-xs text-muted-foreground">{t('instantConsent.nameHint')}</p>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="instantConsentAgree" className="mt-0.5 size-4" />
            <span>{t('instantConsent.agree')}</span>
          </label>
          {error && (
            <p id="instant-consent-error" role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </fieldset>
      )}
    </div>
  );
}

function Submit({ label, pendingLabel, secondary }: { label: string; pendingLabel: string; secondary: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={secondary ? 'outline' : 'default'} disabled={pending} className="h-11 px-6">
      {pending ? pendingLabel : label}
    </Button>
  );
}
