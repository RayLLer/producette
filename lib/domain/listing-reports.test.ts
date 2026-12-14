import { describe, expect, it } from 'vitest';
import {
  REPORT_DESCRIPTION_MAX,
  REPORT_DESCRIPTION_MIN,
  canHostResume,
  canPanelPause,
  canReport,
  canResolveReport,
  photoMinimumApplies,
  reportDescriptionError,
  revisionHasSomethingToReview,
  statusAfterRevisionApproval,
} from './listing-reports';

describe('reportDescriptionError: quien reporta escribe qué no coincide (14-12-2026)', () => {
  it('pide entre 10 y 1000 caracteres, sin contar espacios de los extremos', () => {
    expect(REPORT_DESCRIPTION_MIN).toBe(10);
    expect(REPORT_DESCRIPTION_MAX).toBe(1000);
    expect(reportDescriptionError('')).toBe('tooShort');
    expect(reportDescriptionError('   corto    ')).toBe('tooShort');
    expect(reportDescriptionError('La piscina no existe')).toBeNull();
    expect(reportDescriptionError('a'.repeat(1000))).toBeNull();
    expect(reportDescriptionError('a'.repeat(1001))).toBe('tooLong');
  });
});

describe('canReport: quién puede reportar una publicación', () => {
  const base = { isOwner: false, listingStatus: 'published' as const, hasOpenReport: false };

  it('cualquier persona con sesión, sobre una publicación publicada', () => {
    expect(canReport(base)).toBe('ok');
  });

  it('el Host no reporta lo suyo', () => {
    expect(canReport({ ...base, isOwner: true })).toBe('ownListing');
  });

  it('solo publicaciones publicadas (lo demás no es público)', () => {
    for (const status of ['draft', 'in_review', 'paused', 'rejected'] as const) {
      expect(canReport({ ...base, listingStatus: status })).toBe('notPublished');
    }
  });

  it('uno abierto por persona y publicación', () => {
    expect(canReport({ ...base, hasOpenReport: true })).toBe('alreadyReported');
  });
});

describe('canResolveReport: el panel atiende solo los abiertos', () => {
  it('abierto sí; descartado o pausado ya no', () => {
    expect(canResolveReport('open')).toBe(true);
    expect(canResolveReport('dismissed')).toBe(false);
    expect(canResolveReport('paused')).toBe(false);
  });
});

describe('canPanelPause: el panel pausa una publicación reportada', () => {
  it('publicada o pausada por su Host, si el panel no la pausó ya', () => {
    expect(canPanelPause({ status: 'published', panelPaused: false })).toBe(true);
    expect(canPanelPause({ status: 'paused', panelPaused: false })).toBe(true);
    expect(canPanelPause({ status: 'paused', panelPaused: true })).toBe(false);
  });

  it('no aplica a borradores, en revisión ni rechazadas', () => {
    for (const status of ['draft', 'in_review', 'rejected'] as const) {
      expect(canPanelPause({ status, panelPaused: false })).toBe(false);
    }
  });
});

describe('canHostResume: la pausa del panel no se quita con el botón de siempre', () => {
  it('el Host reanuda lo que él pausó', () => {
    expect(canHostResume({ status: 'paused', panelPaused: false })).toBe(true);
  });

  it('no reanuda lo que pausó el panel', () => {
    expect(canHostResume({ status: 'paused', panelPaused: true })).toBe(false);
  });

  it('solo se reanuda lo pausado', () => {
    expect(canHostResume({ status: 'published', panelPaused: false })).toBe(false);
  });
});

describe('revisionHasSomethingToReview: cuándo se puede enviar a revisión', () => {
  it('con cambios revisables o fotos nuevas', () => {
    expect(revisionHasSomethingToReview({ changes: 1, pendingPhotos: 0, panelPaused: false })).toBe(true);
    expect(revisionHasSomethingToReview({ changes: 0, pendingPhotos: 2, panelPaused: false })).toBe(true);
    expect(revisionHasSomethingToReview({ changes: 0, pendingPhotos: 0, panelPaused: false })).toBe(false);
  });

  it('pausada por el panel: siempre (el Host pudo solo borrar las fotos que no coincidían)', () => {
    expect(revisionHasSomethingToReview({ changes: 0, pendingPhotos: 0, panelPaused: true })).toBe(true);
  });
});

describe('statusAfterRevisionApproval: aprobar la revisión devuelve la publicación pausada por el panel', () => {
  it('pausada por el panel → publicada', () => {
    expect(statusAfterRevisionApproval({ status: 'paused', panelPaused: true })).toBe('published');
  });

  it('en lo demás el estado no cambia (el Host decide si sigue pausada)', () => {
    expect(statusAfterRevisionApproval({ status: 'paused', panelPaused: false })).toBe('paused');
    expect(statusAfterRevisionApproval({ status: 'published', panelPaused: false })).toBe('published');
  });
});

describe('photoMinimumApplies: el mínimo de fotos visibles al borrar', () => {
  it('rige en publicadas y pausadas por su Host', () => {
    expect(photoMinimumApplies({ status: 'published', panelPaused: false })).toBe(true);
    expect(photoMinimumApplies({ status: 'paused', panelPaused: false })).toBe(true);
  });

  it('no rige si la pausó el panel: está oculta y el mínimo se pide al enviarla a revisión', () => {
    expect(photoMinimumApplies({ status: 'paused', panelPaused: true })).toBe(false);
  });

  it('tampoco en borradores ni rechazadas', () => {
    expect(photoMinimumApplies({ status: 'draft', panelPaused: false })).toBe(false);
    expect(photoMinimumApplies({ status: 'rejected', panelPaused: false })).toBe(false);
  });
});
