import { describe, expect, it } from 'vitest';
import {
  MAX_PHOTOS,
  PHOTO_WIDTHS,
  isAcceptedUpload,
  isUploadPathFor,
  movePhoto,
  photoVariantPath,
  uploadPath,
} from './photos';

const LISTING = '2e579857-5dd5-4fd9-b51f-d4d98a32fa9c';
const PHOTO = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f';

describe('rutas de las fotos', () => {
  it('el original va a <listing>/<uuid> en photo-uploads', () => {
    expect(uploadPath(LISTING, PHOTO)).toBe(`${LISTING}/${PHOTO}`);
  });

  it('solo se procesa un original que el servidor emitió para esa publicación', () => {
    expect(isUploadPathFor(LISTING, `${LISTING}/${PHOTO}`)).toBe(true);
    expect(isUploadPathFor(LISTING, `otra/${PHOTO}`)).toBe(false);
    expect(isUploadPathFor(LISTING, `${LISTING}/../secreto`)).toBe(false);
    expect(isUploadPathFor(LISTING, `${LISTING}/${PHOTO}/extra`)).toBe(false);
  });

  it('cada foto publicada tiene tres anchos en WebP', () => {
    expect(PHOTO_WIDTHS).toEqual([400, 800, 1600]);
    expect(photoVariantPath(LISTING, PHOTO, 800)).toBe(`${LISTING}/${PHOTO}-800.webp`);
  });
});

describe('isAcceptedUpload: tipo y tamaño declarados por el navegador', () => {
  it('JPEG, PNG, WebP y HEIC de hasta 25 MB', () => {
    expect(isAcceptedUpload('image/jpeg', 5_000_000)).toBe(true);
    expect(isAcceptedUpload('image/heic', 5_000_000)).toBe(true); // sharp says later if it can read it
    expect(isAcceptedUpload('application/pdf', 1000)).toBe(false);
    expect(isAcceptedUpload('image/jpeg', 26 * 1024 * 1024)).toBe(false);
    expect(isAcceptedUpload('image/jpeg', 0)).toBe(false);
  });
});

describe('movePhoto: reordenar sin perder fotos', () => {
  const ids = ['a', 'b', 'c'];
  it('sube y baja una posición', () => {
    expect(movePhoto(ids, 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(movePhoto(ids, 'b', 1)).toEqual(['a', 'c', 'b']);
  });
  it('en los extremos no cambia nada', () => {
    expect(movePhoto(ids, 'a', -1)).toEqual(ids);
    expect(movePhoto(ids, 'c', 1)).toEqual(ids);
  });
  it('una foto que no está no cambia nada', () => {
    expect(movePhoto(ids, 'z', 1)).toEqual(ids);
  });
  it('hay un tope de fotos por publicación', () => {
    expect(MAX_PHOTOS).toBe(20);
  });
});
