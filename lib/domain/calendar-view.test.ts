import { describe, expect, it } from 'vitest';
import { daySlots, monthGrid, slotState, toggleManualSlot, type Interval } from './calendar-view';

const iso = (s: string) => new Date(s);
const show = (xs: Interval[]) => xs.map((x) => `${x.start.toISOString()}→${x.end.toISOString()}`);

describe('daySlots: las medias horas reales de un día de Miami', () => {
  it('un día normal tiene 48, con su hora local', () => {
    const slots = daySlots('2026-12-14');
    expect(slots).toHaveLength(48);
    expect(slots[0]).toMatchObject({ label: '00:00', start: iso('2026-12-14T05:00:00Z') });
    expect(slots[19]?.label).toBe('09:30');
  });

  it('el domingo de primavera tiene 46 (no existen 02:00 ni 02:30)', () => {
    const slots = daySlots('2027-03-14');
    expect(slots).toHaveLength(46);
    expect(slots.map((s) => s.label)).not.toContain('02:00');
    expect(slots[4]?.label).toBe('03:00');
  });

  it('el domingo de otoño tiene 50 (la 01:00 y la 01:30 se repiten)', () => {
    const slots = daySlots('2026-11-01');
    expect(slots).toHaveLength(50);
    expect(slots.filter((s) => s.label === '01:00')).toHaveLength(2);
  });
});

describe('slotState: qué es cada media hora para una publicación', () => {
  const open: Interval[] = [{ start: iso('2026-12-14T14:00:00Z'), end: iso('2026-12-14T22:00:00Z') }];
  const manual: Interval[] = [{ start: iso('2026-12-14T15:00:00Z'), end: iso('2026-12-14T16:00:00Z') }];
  const bookings: Interval[] = [{ start: iso('2026-12-14T17:00:00Z'), end: iso('2026-12-14T19:00:00Z') }];
  const slot = (h: number, m = 0): Interval => {
    const start = new Date(Date.UTC(2026, 11, 14, h, m));
    return { start, end: new Date(start.getTime() + 30 * 60_000) };
  };

  it('reserva, bloqueo, libre o cerrado', () => {
    expect(slotState(slot(17, 30), open, manual, bookings)).toBe('booking');
    expect(slotState(slot(15), open, manual, bookings)).toBe('manual');
    expect(slotState(slot(14), open, manual, bookings)).toBe('open');
    expect(slotState(slot(13), open, manual, bookings)).toBe('closed');
  });

  it('el margen de una reserva cuenta como reserva', () => {
    const withBuffer: Interval[] = [{ start: iso('2026-12-14T17:00:00Z'), end: iso('2026-12-14T20:00:00Z') }];
    expect(slotState(slot(19, 30), open, manual, withBuffer)).toBe('booking');
  });
});

describe('toggleManualSlot: tocar una media hora la bloquea o la libera', () => {
  const s = (h: number, m = 0): Interval => {
    const start = new Date(Date.UTC(2026, 11, 14, h, m));
    return { start, end: new Date(start.getTime() + 30 * 60_000) };
  };

  it('bloquear una hora libre la añade y la junta con las vecinas', () => {
    expect(show(toggleManualSlot([], s(15)))).toEqual(['2026-12-14T15:00:00.000Z→2026-12-14T15:30:00.000Z']);
    expect(show(toggleManualSlot([s(15)], s(15, 30)))).toEqual(['2026-12-14T15:00:00.000Z→2026-12-14T16:00:00.000Z']);
    expect(show(toggleManualSlot([s(15), s(16)], s(15, 30)))).toEqual(['2026-12-14T15:00:00.000Z→2026-12-14T16:30:00.000Z']);
  });

  it('tocar una media hora bloqueada la libera y parte el bloqueo si hace falta', () => {
    const block: Interval = { start: iso('2026-12-14T15:00:00Z'), end: iso('2026-12-14T17:00:00Z') };
    expect(show(toggleManualSlot([block], s(16)))).toEqual([
      '2026-12-14T15:00:00.000Z→2026-12-14T16:00:00.000Z',
      '2026-12-14T16:30:00.000Z→2026-12-14T17:00:00.000Z',
    ]);
    expect(toggleManualSlot([s(15)], s(15))).toEqual([]);
  });
});

describe('monthGrid: el mes empieza en lunes', () => {
  it('diciembre de 2026 empieza en martes: un hueco antes del día 1', () => {
    const grid = monthGrid('2026-12');
    expect(grid.slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(grid.filter(Boolean)).toHaveLength(31);
  });
});
