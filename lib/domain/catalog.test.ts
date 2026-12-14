import { describe, expect, it } from 'vitest';
import { CatalogItemInput, CategoryPageInput, catalogKey, categorySlug } from './catalog';

describe('catalogKey: clave estable a partir del nombre en español', () => {
  it('minúsculas, sin acentos y con guiones', () => {
    expect(catalogKey('Rooftop o terraza')).toBe('rooftop-o-terraza');
    expect(catalogKey('Galería o salón de eventos')).toBe('galeria-o-salon-de-eventos');
    expect(catalogKey('  Wi‑Fi / Internet  ')).toBe('wi-fi-internet');
    expect(catalogKey('Ñandú & Cía.')).toBe('nandu-cia');
  });

  it('nunca más de 40 caracteres ni guiones en los extremos', () => {
    const key = catalogKey('Montaje y desmontaje de set con equipo completo de iluminación');
    expect(key.length).toBeLessThanOrEqual(40);
    expect(key).not.toMatch(/^-|-$/);
  });

  it('un nombre sin letras ni números no da clave', () => {
    expect(catalogKey('¡¿?!')).toBe('');
  });
});

describe('CatalogItemInput: lo que el admin escribe', () => {
  const base = { nameEs: 'Rooftop o terraza', nameEn: 'Rooftop or terrace', sortOrder: '20', reason: 'Lista inicial' };

  it('acepta nombres en los dos idiomas, orden y motivo', () => {
    const parsed = CatalogItemInput.parse(base);
    expect(parsed).toEqual({ nameEs: 'Rooftop o terraza', nameEn: 'Rooftop or terrace', sortOrder: 20, reason: 'Lista inicial' });
  });

  it('recorta espacios y exige los dos nombres y el motivo', () => {
    expect(CatalogItemInput.parse({ ...base, nameEs: '  Yate  ' }).nameEs).toBe('Yate');
    expect(CatalogItemInput.safeParse({ ...base, nameEn: '   ' }).success).toBe(false);
    expect(CatalogItemInput.safeParse({ ...base, reason: ' ' }).success).toBe(false);
    expect(CatalogItemInput.safeParse({ ...base, nameEs: 'x'.repeat(61) }).success).toBe(false);
  });

  it('el orden es un entero entre 0 y 9999', () => {
    expect(CatalogItemInput.safeParse({ ...base, sortOrder: '-1' }).success).toBe(false);
    expect(CatalogItemInput.safeParse({ ...base, sortOrder: '2.5' }).success).toBe(false);
    expect(CatalogItemInput.parse({ ...base, sortOrder: '' }).sortOrder).toBe(0);
  });
});

describe('CategoryPageInput: título e introducción de la página de una categoría', () => {
  const base = { pageTitleEs: ' Lofts en Miami ', pageTitleEn: 'Lofts in Miami', pageIntroEs: 'Texto.', pageIntroEn: 'Text.' };

  it('recorta y acepta los cuatro textos', () => {
    expect(CategoryPageInput.parse(base)).toEqual({
      pageTitleEs: 'Lofts en Miami',
      pageTitleEn: 'Lofts in Miami',
      pageIntroEs: 'Texto.',
      pageIntroEn: 'Text.',
    });
  });

  it('un texto vacío o ausente queda nulo (la página usa el genérico)', () => {
    expect(CategoryPageInput.parse({ ...base, pageTitleEs: '  ', pageIntroEn: undefined })).toMatchObject({
      pageTitleEs: null,
      pageIntroEn: null,
    });
  });

  it('título hasta 80 caracteres e introducción hasta 400', () => {
    expect(CategoryPageInput.safeParse({ ...base, pageTitleEn: 'x'.repeat(81) }).success).toBe(false);
    expect(CategoryPageInput.safeParse({ ...base, pageIntroEs: 'x'.repeat(401) }).success).toBe(false);
    expect(CategoryPageInput.safeParse({ ...base, pageIntroEs: 'x'.repeat(400) }).success).toBe(true);
  });
});

describe('categorySlug: URL de la página de una categoría', () => {
  it('sale del nombre en cada idioma, sin acentos', () => {
    expect(categorySlug('Galerías y salones de eventos', 'x')).toBe('galerias-y-salones-de-eventos');
    expect(categorySlug('Set build & strike', 'x')).toBe('set-build-strike');
  });

  it('sin letras ni números usa la clave', () => {
    expect(categorySlug('¿?', 'otros')).toBe('otros');
  });
});
