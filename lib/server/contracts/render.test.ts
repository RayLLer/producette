import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderContract, versionsOf, type ContractData } from './render';

const sample: ContractData = {
  id: '3f1c2a9e-0000-4000-8000-000000000001',
  language: 'bilingual',
  templateVersion: '2026-12-28-borrador',
  generatedAt: new Date('2027-01-05T15:00:00Z'),
  clientName: 'Ana Pérez Núñez',
  hostName: 'Loft Wynwood LLC',
  listing: { title: 'Loft industrial con luz natural', kind: 'location', area: { es: 'Wynwood', en: 'Wynwood' } },
  startsAt: new Date('2027-01-20T15:00:00Z'),
  endsAt: new Date('2027-01-20T19:00:00Z'),
  people: 12,
  productionType: { es: 'Sesión de fotos', en: 'Photo shoot' },
  title: 'Sesión de fotos para catálogo ¿con montaje?',
  lines: [
    { kind: 'hours', description: '', quantity: 4, unitCents: 15000, amountCents: 60000 },
    { kind: 'cleaning', description: '', quantity: 1, unitCents: 7500, amountCents: 7500 },
  ],
  clause: 'Incluye la zona de carga. ¡Sin humo!',
  priceCents: 67500,
  clientFeeCents: 3375,
  clientTotalCents: 70875,
};

/** Pages in the PDF (react-pdf writes one /Type /Page object per page). */
const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe('PDF del contrato', () => {
  it('un PDF válido cuyo SHA-256 es el de sus bytes', async () => {
    const { buffer, sha256 } = await renderContract({ ...sample, language: 'es' });
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(sha256).toBe(createHash('sha256').update(buffer).digest('hex'));
    expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(pages(buffer)).toBeGreaterThanOrEqual(1);
  });

  it('bilingüe: la versión en inglés (que prevalece) y después la española', async () => {
    expect(versionsOf('bilingual')).toEqual(['en', 'es']);
    expect(versionsOf('es')).toEqual(['es']);
    const one = await renderContract({ ...sample, language: 'en' });
    const both = await renderContract(sample);
    expect(pages(both.buffer)).toBe(2 * pages(one.buffer));
    // A look at it by hand: the scratch path is set only when someone asks for it.
    if (process.env.CONTRACT_PDF_SAMPLE) writeFileSync(process.env.CONTRACT_PDF_SAMPLE, both.buffer);
  });
});
