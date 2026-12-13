'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowLeft, ArrowRight, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { ACCEPTED_UPLOAD_TYPES, MAX_PHOTOS } from '@/lib/domain/photos';
import type { ListingPhoto } from '@/lib/server/photos';
import { finishPhotoUpload, removePhoto, requestPhotoUpload, shiftPhoto } from './photo-actions';

type Status = { name: string; state: 'working' | 'done' | 'error'; error?: string };

// Photos of a listing: upload (one at a time, straight to Storage with a signed URL), order
// (the first is the cover) and delete. The server strips EXIF/GPS and makes three widths.
export function PhotoManager({
  listingId,
  title,
  initial,
  minPhotos,
  live = false,
}: {
  listingId: string;
  title: string;
  initial: ListingPhoto[];
  minPhotos: number;
  /** Published or paused listing: new photos wait for review (N3 4b). */
  live?: boolean;
}) {
  const t = useTranslations('HostListings.photos');
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState(initial);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);

  const errorText = (code: string, name = '') => t(`errors.${code}` as 'errors.generic', { name, max: MAX_PHOTOS });

  async function upload(files: FileList) {
    setBusy(true);
    setActionError(null);
    const list = Array.from(files);
    setStatuses(list.map((f) => ({ name: f.name, state: 'working' })));
    const supabase = createClient();
    const update = (i: number, s: Partial<Status>) =>
      setStatuses((prev) => prev.map((x, j) => (j === i ? { ...x, ...s } : x)));

    for (const [i, file] of list.entries()) {
      try {
        const ticket = await requestPhotoUpload(listingId, { contentType: file.type, size: file.size });
        if (!ticket.ok) {
          update(i, { state: 'error', error: errorText(ticket.error, file.name) });
          continue;
        }
        const { error } = await supabase.storage
          .from('photo-uploads')
          .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: file.type });
        if (error) {
          update(i, { state: 'error', error: errorText('uploadFailed', file.name) });
          continue;
        }
        const done = await finishPhotoUpload(listingId, ticket.path);
        if (!done.ok) {
          update(i, { state: 'error', error: errorText(done.error, file.name) });
          continue;
        }
        setPhotos((prev) => [...prev, done.photo]);
        update(i, { state: 'done' });
      } catch {
        update(i, { state: 'error', error: errorText('uploadFailed', file.name) });
      }
    }
    setBusy(false);
    if (input.current) input.current.value = '';
    router.refresh(); // the "what is missing" list counts the photos
  }

  function act(run: () => Promise<{ ok: true } | { ok: false; error: string }>, optimistic: (p: ListingPhoto[]) => ListingPhoto[]) {
    setActionError(null);
    const before = photos;
    setPhotos(optimistic(photos));
    startTransition(async () => {
      const result = await run();
      if (!result.ok) {
        setPhotos(before);
        setActionError(errorText(result.error));
      }
      router.refresh();
    });
  }

  const move = (id: string, direction: -1 | 1) =>
    act(
      () => shiftPhoto(listingId, id, direction),
      (p) => {
        const i = p.findIndex((x) => x.id === id);
        const j = i + direction;
        if (i < 0 || j < 0 || j >= p.length) return p;
        const next = [...p];
        [next[i], next[j]] = [next[j]!, next[i]!];
        return next;
      },
    );
  const remove = (id: string) => act(() => removePhoto(listingId, id), (p) => p.filter((x) => x.id !== id));

  return (
    <section aria-labelledby={`${inputId}-title`} className="grid gap-4 rounded-lg border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`${inputId}-title`} className="font-semibold">
          {t('title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('count', { count: photos.length, max: MAX_PHOTOS })}</p>
      </div>
      <p className="text-sm text-muted-foreground">{t('intro', { min: minPhotos, max: MAX_PHOTOS })}</p>
      {live && <p className="text-sm text-muted-foreground">{t('liveRule', { min: minPhotos })}</p>}

      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 tablet:grid-cols-3 desktop:grid-cols-4">
          {photos.map((photo, i) => (
            <li key={photo.id} className="grid gap-2">
              <div className="relative overflow-hidden rounded-md border bg-muted">
                {/* Variants made by sharp; the browser picks the width it needs. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.src[400]}
                  srcSet={`${photo.src[400]} 400w, ${photo.src[800]} 800w, ${photo.src[1600]} 1600w`}
                  sizes="(min-width: 900px) 25vw, (min-width: 600px) 33vw, 50vw"
                  alt={t('alt', { title, n: i + 1 })}
                  width={photo.width}
                  height={photo.height}
                  loading="lazy"
                  className="aspect-[4/3] h-auto w-full object-cover"
                />
                {i === 0 && (
                  <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-xs font-medium">
                    {t('cover')}
                  </span>
                )}
                {!photo.approved && (
                  <span className="absolute bottom-2 left-2 rounded-full bg-background/90 px-2 py-0.5 text-xs font-medium">
                    {t('pendingReview')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-11"
                  disabled={pending || busy || i === 0}
                  aria-label={t('moveUp', { n: i + 1 })}
                  onClick={() => move(photo.id, -1)}
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-11"
                  disabled={pending || busy || i === photos.length - 1}
                  aria-label={t('moveDown', { n: i + 1 })}
                  onClick={() => move(photo.id, 1)}
                >
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="ml-auto size-11"
                  disabled={pending || busy}
                  aria-label={t('remove', { n: i + 1 })}
                  onClick={() => remove(photo.id)}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-2">
        <label
          htmlFor={inputId}
          className="inline-flex h-11 w-fit cursor-pointer items-center rounded-md border bg-card px-5 text-sm font-medium hover:bg-secondary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60"
        >
          {busy ? t('uploading') : t('add')}
          <input
            ref={input}
            id={inputId}
            type="file"
            multiple
            accept={ACCEPTED_UPLOAD_TYPES.join(',')}
            disabled={busy || photos.length >= MAX_PHOTOS}
            className="sr-only"
            onChange={(e) => e.target.files?.length && upload(e.target.files)}
          />
        </label>
        <p className="text-xs text-muted-foreground">{t('privacy')}</p>
      </div>

      {(statuses.length > 0 || actionError) && (
        <ul aria-live="polite" className="grid gap-1 text-sm">
          {statuses.map((s, i) => (
            <li key={`${s.name}-${i}`} className={s.state === 'error' ? 'text-destructive' : 'text-muted-foreground'}>
              {s.state === 'working' ? t('working', { name: s.name }) : s.state === 'done' ? t('done', { name: s.name }) : s.error}
            </li>
          ))}
          {actionError && <li className="text-destructive">{actionError}</li>}
        </ul>
      )}
    </section>
  );
}
