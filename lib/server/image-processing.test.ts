import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { ImageRejected, processChatPhoto, processListingPhoto } from './image-processing';

// A camera photo with GPS and camera data in its EXIF, made with sharp itself (no binary fixture
// in the repo). Orientation 6 = taken with the phone rotated: the stored pixels are landscape.
async function cameraPhoto(opts: { width: number; height: number; orientation?: number; format?: 'jpeg' | 'png' }) {
  const img = sharp({
    create: { width: opts.width, height: opts.height, channels: 3, background: { r: 200, g: 120, b: 80 } },
  });
  if ((opts.format ?? 'jpeg') === 'png') return img.png().toBuffer();
  return img
    .withExif({
      IFD0: { Make: 'TestPhone', Model: 'Producette 1' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '25/1 46/1 3054/100',
        GPSLongitudeRef: 'W',
        GPSLongitude: '80/1 11/1 3048/100',
      },
    })
    // Only to BUILD the test input (an Orientation tag); the code under test never uses it.
    .withMetadata({ orientation: opts.orientation ?? 1 })
    .jpeg()
    .toBuffer();
}

describe('processListingPhoto: privacidad y tamaños', () => {
  it('la foto de prueba sí trae GPS (si no, el test no probaría nada)', async () => {
    const meta = await sharp(await cameraPhoto({ width: 2000, height: 1500 })).metadata();
    expect(meta.exif).toBeDefined();
    expect(meta.exif!.toString('latin1')).toContain('TestPhone');
  });

  it('quita EXIF, GPS, ICC y XMP de cada variante', async () => {
    const out = await processListingPhoto(await cameraPhoto({ width: 2000, height: 1500 }));
    for (const v of out.variants) {
      const meta = await sharp(v.buffer).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(v.buffer.toString('latin1')).not.toContain('TestPhone');
    }
  });

  it('genera 400, 800 y 1600 de ancho sin agrandar fotos chicas', async () => {
    const big = await processListingPhoto(await cameraPhoto({ width: 2000, height: 1500 }));
    expect(big.variants.map((v) => v.width)).toEqual([400, 800, 1600]);
    expect((await sharp(big.variants[2]!.buffer).metadata()).width).toBe(1600);
    expect(big).toMatchObject({ width: 1600, height: 1200 });

    const small = await processListingPhoto(await cameraPhoto({ width: 1000, height: 750 }));
    expect((await sharp(small.variants[2]!.buffer).metadata()).width).toBe(1000);
  });

  it('aplica la orientación antes de quitar el EXIF (foto tomada en vertical)', async () => {
    const out = await processListingPhoto(await cameraPhoto({ width: 1600, height: 1200, orientation: 6 }));
    const meta = await sharp(out.variants[2]!.buffer).metadata();
    expect(meta.height).toBeGreaterThan(meta.width!);
    expect(out.height).toBeGreaterThan(out.width);
  });

  it('acepta PNG', async () => {
    const out = await processListingPhoto(await cameraPhoto({ width: 900, height: 600, format: 'png' }));
    expect(out.variants).toHaveLength(3);
  });

  it('rechaza lo que no es una imagen y las fotos diminutas', async () => {
    await expect(processListingPhoto(Buffer.from('%PDF-1.7 not an image'))).rejects.toBeInstanceOf(ImageRejected);
    await expect(processListingPhoto(await cameraPhoto({ width: 200, height: 150 }))).rejects.toMatchObject({ code: 'tooSmall' });
  });
});

describe('processChatPhoto: fotos del chat (N6 2b)', () => {
  it('quita EXIF y GPS, y deja una miniatura y la foto completa', async () => {
    const out = await processChatPhoto(await cameraPhoto({ width: 2400, height: 1800 }));
    expect(out.variants.map((v) => v.width)).toEqual([400, 1600]);
    expect(out).toMatchObject({ width: 1600, height: 1200 });
    for (const v of out.variants) {
      const meta = await sharp(v.buffer).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(v.buffer.toString('latin1')).not.toContain('TestPhone');
    }
  });

  it('acepta fotos chicas (una captura) sin agrandarlas, derechas', async () => {
    const small = await processChatPhoto(await cameraPhoto({ width: 300, height: 200 }));
    expect((await sharp(small.variants[1]!.buffer).metadata()).width).toBe(300);
    const portrait = await processChatPhoto(await cameraPhoto({ width: 1600, height: 1200, orientation: 6 }));
    expect(portrait.height).toBeGreaterThan(portrait.width);
  });

  it('rechaza lo que no es una imagen', async () => {
    await expect(processChatPhoto(Buffer.from('%PDF-1.7 not an image'))).rejects.toMatchObject({ code: 'unsupported' });
  });
});
