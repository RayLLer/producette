import sharp, { type Metadata } from 'sharp';
import { PHOTO_WIDTHS, type PhotoWidth } from '@/lib/domain/photos';

// Photo processing with sharp (Node only: Server Actions and route handlers, never the proxy or
// the browser). No 'server-only' import so Vitest can test it; it reads no secrets.
//
// Privacy (CLAUDE.md): sharp does not copy metadata (EXIF, GPS, ICC, XMP) unless asked with
// withMetadata()/keepMetadata()/keepExif(), which are NEVER called here. rotate() applies the
// EXIF orientation first, so the photo keeps the right way up after the EXIF is gone.

export type ImageRejectReason = 'unsupported' | 'tooSmall' | 'tooLarge';

export class ImageRejected extends Error {
  constructor(public readonly code: ImageRejectReason) {
    super(`image_rejected:${code}`);
    this.name = 'ImageRejected';
  }
}

const MIN_SIDE = 400; // smaller photos look bad on a listing page
const MAX_INPUT_PIXELS = 50_000_000; // ~ 8K; guards memory against decompression bombs
const READABLE = ['jpeg', 'png', 'webp'];

export interface ProcessedPhoto {
  /** Size of the largest variant, after rotation. */
  width: number;
  height: number;
  variants: { width: PhotoWidth; buffer: Buffer }[];
}

export async function processListingPhoto(input: Buffer): Promise<ProcessedPhoto> {
  let meta: Metadata;
  try {
    meta = await sharp(input, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    throw new ImageRejected(/pixel limit/i.test(message) ? 'tooLarge' : 'unsupported');
  }
  // HEIC from iPhones: the prebuilt sharp only reads AVIF, so it ends up here (asks for JPEG).
  if (!meta.format || !READABLE.includes(meta.format)) throw new ImageRejected('unsupported');

  const base = sharp(input, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS }).rotate();
  const upright = await base.clone().toBuffer({ resolveWithObject: true });
  const { width, height } = upright.info;
  if (Math.min(width, height) < MIN_SIDE) throw new ImageRejected('tooSmall');

  const variants = await Promise.all(
    PHOTO_WIDTHS.map(async (w) => ({
      width: w,
      buffer: await base.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(),
    })),
  );
  const largest = Math.min(PHOTO_WIDTHS[PHOTO_WIDTHS.length - 1]!, width);
  return { width: largest, height: Math.round((height * largest) / width), variants };
}
