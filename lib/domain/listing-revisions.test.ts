import { describe, expect, it } from 'vitest';
import {
  canChangeRevision,
  canRemovePhoto,
  editsLive,
  reviewedChanges,
  type ReviewedFields,
} from './listing-revisions';

const live: ReviewedFields = {
  primaryLocale: 'es',
  titleEs: 'Loft con luz natural',
  titleEn: null,
  descriptionEs: 'Loft industrial.',
  descriptionEn: null,
  zoneKey: 'wynwood',
  address: '250 NW 23rd St, Miami',
  lat: 25.8005,
  lng: -80.1994,
  coversAllMiami: false,
  serviceZones: [],
};

describe('editsLive: qué publicaciones se editan con la regla de cambios', () => {
  it('publicadas y pausadas; los borradores y rechazadas se editan como siempre', () => {
    expect(editsLive('published')).toBe(true);
    expect(editsLive('paused')).toBe(true);
    expect(editsLive('draft')).toBe(false);
    expect(editsLive('rejected')).toBe(false);
    expect(editsLive('in_review')).toBe(false);
  });
});

describe('reviewedChanges: qué campos que pasan por revisión cambiaron', () => {
  it('sin cambios no hay nada que revisar', () => {
    expect(reviewedChanges(live, { ...live })).toEqual([]);
  });

  it('detecta título, descripción, idioma, zona y dirección', () => {
    expect(
      reviewedChanges(live, { ...live, titleEs: 'Loft nuevo', descriptionEn: 'Sunny loft', zoneKey: 'midtown', lat: 25.81 }),
    ).toEqual(['texts', 'location']);
    expect(reviewedChanges(live, { ...live, primaryLocale: 'en', titleEn: 'Loft' })).toEqual(['texts']);
  });

  it('espacios de más y vacío contra nulo no cuentan como cambio', () => {
    expect(reviewedChanges(live, { ...live, titleEs: '  Loft con luz natural ', titleEn: '' })).toEqual([]);
  });

  it('las zonas de un servicio, en cualquier orden', () => {
    const service = { ...live, zoneKey: null, address: null, lat: null, lng: null, serviceZones: ['brickell', 'wynwood'] };
    expect(reviewedChanges(service, { ...service, serviceZones: ['wynwood', 'brickell'] })).toEqual([]);
    expect(reviewedChanges(service, { ...service, serviceZones: ['wynwood'] })).toEqual(['location']);
    expect(reviewedChanges(service, { ...service, coversAllMiami: true })).toEqual(['location']);
  });
});

describe('canChangeRevision: estados de un cambio pendiente', () => {
  it('el Host envía un cambio en preparación; el panel aprueba o rechaza uno en revisión', () => {
    expect(canChangeRevision('draft', 'submit')).toBe(true);
    expect(canChangeRevision('in_review', 'submit')).toBe(false);
    expect(canChangeRevision('in_review', 'approve')).toBe(true);
    expect(canChangeRevision('in_review', 'reject')).toBe(true);
    expect(canChangeRevision('draft', 'approve')).toBe(false);
  });

  it('el Host descarta un cambio en preparación, no uno en revisión', () => {
    expect(canChangeRevision('draft', 'discard')).toBe(true);
    expect(canChangeRevision('in_review', 'discard')).toBe(false);
  });
});

describe('canRemovePhoto: no dejar una publicada con menos de 5 fotos visibles', () => {
  it('en una publicada, solo si quedan al menos 5 aprobadas', () => {
    expect(canRemovePhoto({ live: true, approvedPhotos: 6, removingApproved: true })).toBe(true);
    expect(canRemovePhoto({ live: true, approvedPhotos: 5, removingApproved: true })).toBe(false);
  });
  it('una foto nueva pendiente siempre se puede quitar', () => {
    expect(canRemovePhoto({ live: true, approvedPhotos: 5, removingApproved: false })).toBe(true);
  });
  it('en un borrador, siempre', () => {
    expect(canRemovePhoto({ live: false, approvedPhotos: 1, removingApproved: true })).toBe(true);
  });
});
