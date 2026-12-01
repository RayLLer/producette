import { describe, expect, it } from 'vitest';
import { CatalogItemInput, catalogKey } from './catalog';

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
