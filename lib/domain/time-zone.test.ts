import { describe, expect, it } from 'vitest';
import { addDays, calendarDateIn, isoWeekday, wallClockToInstant } from './time-zone';

describe('wallClockToInstant: hora de Miami → instante real', () => {
  it('un día normal, en invierno y en verano', () => {
    expect(wallClockToInstant('2026-12-14', 9 * 60).toISOString()).toBe('2026-12-14T14:00:00.000Z');
    expect(wallClockToInstant('2026-07-13', 9 * 60).toISOString()).toBe('2026-07-13T13:00:00.000Z');
  });

  it('pasar de 1440 minutos sigue en el día siguiente', () => {
    expect(wallClockToInstant('2026-12-18', 26 * 60).toISOString()).toBe('2026-12-19T07:00:00.000Z'); // sábado 02:00
  });

  it('primavera: la hora que no existe (02:30) cae después del salto (03:30)', () => {
    expect(wallClockToInstant('2027-03-14', 2 * 60 + 30).toISOString()).toBe('2027-03-14T07:30:00.000Z');
    expect(wallClockToInstant('2027-03-14', 4 * 60).toISOString()).toBe('2027-03-14T08:00:00.000Z');
  });

  it('otoño: la hora que se repite (01:30) es la primera vez', () => {
    expect(wallClockToInstant('2026-11-01', 90).toISOString()).toBe('2026-11-01T05:30:00.000Z'); // 01:30 EDT
    expect(wallClockToInstant('2026-11-01', 4 * 60).toISOString()).toBe('2026-11-01T09:00:00.000Z'); // 04:00 EST
  });
});

describe('fechas de calendario', () => {
  it('suma días y da el día de la semana ISO', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(isoWeekday('2026-12-14')).toBe(1); // lunes
    expect(isoWeekday('2026-12-20')).toBe(7); // domingo
  });

  it('la fecha de Miami de un instante', () => {
    expect(calendarDateIn(new Date('2026-12-19T04:59:00Z'))).toBe('2026-12-18');
  });
});
