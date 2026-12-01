import { describe, expect, it } from 'vitest';
import {
  MIN_PHOTOS,
  ListingDraftInput,
  dollarsToCents,
  centsToDollarsInput,
  isInMiamiArea,
  missingForReview,
  type ListingForReview,
} from './listings';

describe('dollarsToCents: el Host escribe dólares, se guardan centavos', () => {
  it('enteros y con hasta dos decimales', () => {
    expect(dollarsToCents('150')).toBe(15000);
    expect(dollarsToCents('150.5')).toBe(15050);
    expect(dollarsToCents('150.05')).toBe(15005);
    expect(dollarsToCents('1,500')).toBe(150000);
    expect(dollarsToCents(' $95 ')).toBe(9500);
  });

  it('nada de tres decimales, negativos, texto ni montos absurdos', () => {
    for (const bad of ['150.555', '-10', 'abc', '1e3', '', '100000.01']) {
      expect(dollarsToCents(bad)).toBeNull();
    }
  });

  it('vuelta para mostrar en el formulario', () => {
    expect(centsToDollarsInput(15000)).toBe('150');
    expect(centsToDollarsInput(15050)).toBe('150.50');
    expect(centsToDollarsInput(null)).toBe('');
  });
});

describe('isInMiamiArea: el punto del mapa tiene que estar en el sur de Florida', () => {
  it('Miami sí; lejos, no', () => {
    expect(isInMiamiArea({ lat: 25.7617, lng: -80.1918 })).toBe(true);
    expect(isInMiamiArea({ lat: 25.79, lng: -80.13 })).toBe(true); // Miami Beach
    expect(isInMiamiArea({ lat: 40.71, lng: -74.0 })).toBe(false); // Nueva York
    expect(isInMiamiArea({ lat: 0, lng: 0 })).toBe(false);
  });
});

describe('ListingDraftInput: lo que llega del formulario', () => {
  const base = {
    primaryLocale: 'es',
    titleEs: 'Loft con luz natural',
    hourlyPrice: '150',
    minHours: '3',
  };

  it('convierte precios a centavos y deja vacío lo opcional', () => {
    const d = ListingDraftInput.parse({ ...base, dailyPrice: '950', overtimePrice: '', capacity: '40' });
    expect(d).toMatchObject({ hourlyPriceCents: 15000, dailyPriceCents: 95000, overtimeHourlyCents: null, minHours: 3, capacity: 40 });
    expect(d.titleEn).toBeNull();
    expect(d.descriptionEs).toBeNull();
  });

  it('el título en el idioma principal es obligatorio; el otro, opcional', () => {
    expect(ListingDraftInput.safeParse({ ...base, titleEs: '  ' }).success).toBe(false);
    const en = ListingDraftInput.safeParse({ ...base, primaryLocale: 'en', titleEs: '', titleEn: 'Sunny loft' });
    expect(en.success).toBe(true);
  });

  it('precios y horas fuera de rango se rechazan con su clave de error', () => {
    const r = ListingDraftInput.safeParse({ ...base, hourlyPrice: '12.345', minHours: '0' });
    expect(r.success).toBe(false);
    const issues = r.success ? [] : r.error.issues.map((i) => `${i.path.join('.')}:${i.message}`);
    expect(issues).toContain('hourlyPrice:priceInvalid');
    expect(issues).toContain('minHours:minHoursInvalid');
  });

  it('textos largos se rechazan', () => {
    expect(ListingDraftInput.safeParse({ ...base, titleEs: 'x'.repeat(81) }).success).toBe(false);
    expect(ListingDraftInput.safeParse({ ...base, descriptionEs: 'x'.repeat(4001) }).success).toBe(false);
  });

  it('casillas: marcadas = true', () => {
    const d = ListingDraftInput.parse({ ...base, instantBook: 'on', requiresCoi: 'on' });
    expect(d).toMatchObject({ instantBook: true, requiresCoi: true, hasFilmingPermits: false });
  });
});

describe('missingForReview: qué falta para enviarla a revisión', () => {
  const location: ListingForReview = {
    kind: 'location',
    primaryLocale: 'es',
    titleEs: 'Loft',
    titleEn: null,
    descriptionEs: 'Loft industrial con ventanales.',
    descriptionEn: null,
    hourlyPriceCents: 15000,
    minHours: 3,
    capacity: 40,
    zoneKey: 'wynwood',
    hasExactLocation: true,
    serviceZoneCount: 0,
    coversAllMiami: false,
    photoCount: MIN_PHOTOS,
    ownershipDeclared: true,
  };

  it('una locación completa no tiene pendientes', () => {
    expect(missingForReview(location)).toEqual([]);
  });

  it('lista lo que falta, en orden de formulario', () => {
    expect(
      missingForReview({ ...location, descriptionEs: null, capacity: null, hasExactLocation: false, photoCount: 2, ownershipDeclared: false }),
    ).toEqual(['description', 'capacity', 'location', 'photos', 'ownership']);
  });

  it('la descripción cuenta en el idioma principal', () => {
    expect(missingForReview({ ...location, primaryLocale: 'en', titleEn: 'Loft', descriptionEn: null })).toEqual(['description']);
  });

  it('un servicio necesita zonas o Todo Miami, no dirección, capacidad ni declaración', () => {
    const service: ListingForReview = {
      ...location,
      kind: 'service',
      capacity: null,
      zoneKey: null,
      hasExactLocation: false,
      ownershipDeclared: false,
    };
    expect(missingForReview(service)).toEqual(['serviceZones']);
    expect(missingForReview({ ...service, serviceZoneCount: 2 })).toEqual([]);
    expect(missingForReview({ ...service, coversAllMiami: true })).toEqual([]);
  });
});
