import { describe, expect, it } from 'vitest';
import {
  BUFFER_DEFAULT_MINUTES,
  blockedUntil,
  canBook,
  freeIntervals,
  isValidBuffer,
  openWindows,
  validateWeeklyHours,
  type Interval,
  type WeeklyRange,
} from './availability';

const iso = (s: string) => new Date(s);
const show = (xs: Interval[]) => xs.map((x) => `${x.start.toISOString()}→${x.end.toISOString()}`);

describe('validateWeeklyHours: tramos de 30 minutos, sin solaparse', () => {
  it('acepta tramos válidos, también los que cruzan medianoche', () => {
    expect(validateWeeklyHours([
      { weekday: 1, startMinute: 9 * 60, durationMinutes: 8 * 60 },
      { weekday: 5, startMinute: 18 * 60, durationMinutes: 8 * 60 }, // viernes 18:00 → sábado 02:00
    ])).toEqual([]);
  });

  it('rechaza minutos que no van de 30 en 30, y duraciones fuera de rango', () => {
    expect(validateWeeklyHours([{ weekday: 1, startMinute: 9 * 60 + 15, durationMinutes: 60 }])).toEqual(['step']);
    expect(validateWeeklyHours([{ weekday: 1, startMinute: 9 * 60, durationMinutes: 0 }])).toEqual(['duration']);
    expect(validateWeeklyHours([{ weekday: 1, startMinute: 9 * 60, durationMinutes: 25 * 60 }])).toEqual(['duration']);
    expect(validateWeeklyHours([{ weekday: 8, startMinute: 0, durationMinutes: 60 }])).toEqual(['weekday']);
  });

  it('rechaza tramos que se pisan, también a través de la medianoche y del domingo al lunes', () => {
    expect(validateWeeklyHours([
      { weekday: 1, startMinute: 9 * 60, durationMinutes: 4 * 60 },
      { weekday: 1, startMinute: 12 * 60, durationMinutes: 2 * 60 },
    ])).toEqual(['overlap']);
    expect(validateWeeklyHours([
      { weekday: 1, startMinute: 20 * 60, durationMinutes: 6 * 60 }, // lunes 20:00 → martes 02:00
      { weekday: 2, startMinute: 1 * 60, durationMinutes: 2 * 60 },
    ])).toEqual(['overlap']);
    expect(validateWeeklyHours([
      { weekday: 7, startMinute: 22 * 60, durationMinutes: 4 * 60 }, // domingo 22:00 → lunes 02:00
      { weekday: 1, startMinute: 1 * 60, durationMinutes: 60 },
    ])).toEqual(['overlap']);
    // Back to back is fine.
    expect(validateWeeklyHours([
      { weekday: 1, startMinute: 9 * 60, durationMinutes: 3 * 60 },
      { weekday: 1, startMinute: 12 * 60, durationMinutes: 3 * 60 },
    ])).toEqual([]);
  });
});

describe('openWindows: el horario semanal en instantes reales, en hora de Miami', () => {
  const weekdays9to5: WeeklyRange[] = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 9 * 60, durationMinutes: 8 * 60 }));

  it('en verano (EDT, UTC−4) y en invierno (EST, UTC−5)', () => {
    // Monday 2026-07-13
    expect(show(openWindows(weekdays9to5, '2026-07-13', 1))).toEqual(['2026-07-13T13:00:00.000Z→2026-07-13T21:00:00.000Z']);
    // Monday 2026-12-14
    expect(show(openWindows(weekdays9to5, '2026-12-14', 1))).toEqual(['2026-12-14T14:00:00.000Z→2026-12-14T22:00:00.000Z']);
  });

  it('una semana completa da 5 ventanas, sin fin de semana', () => {
    expect(openWindows(weekdays9to5, '2026-12-14', 7)).toHaveLength(5);
  });

  it('un tramo que cruza medianoche aparece entero y también desde el día anterior', () => {
    const fridayNight: WeeklyRange[] = [{ weekday: 5, startMinute: 18 * 60, durationMinutes: 8 * 60 }];
    // Friday 2026-12-18 18:00 EST → Saturday 02:00 EST, clipped to the day asked (until 00:00).
    expect(show(openWindows(fridayNight, '2026-12-18', 1))).toEqual(['2026-12-18T23:00:00.000Z→2026-12-19T05:00:00.000Z']);
    // Asking for both days gives the whole range.
    expect(show(openWindows(fridayNight, '2026-12-18', 2))).toEqual(['2026-12-18T23:00:00.000Z→2026-12-19T07:00:00.000Z']);
    // Asking only for Saturday: the window that started Friday still covers 00:00–02:00.
    expect(show(openWindows(fridayNight, '2026-12-19', 1))).toEqual(['2026-12-19T05:00:00.000Z→2026-12-19T07:00:00.000Z']);
  });

  it('el domingo del cambio de primavera (2027-03-14) el tramo 00:00–04:00 dura 3 horas reales', () => {
    const sunday: WeeklyRange[] = [{ weekday: 7, startMinute: 0, durationMinutes: 4 * 60 }];
    const [w] = openWindows(sunday, '2027-03-14', 1);
    expect(w!.start.toISOString()).toBe('2027-03-14T05:00:00.000Z'); // 00:00 EST
    expect(w!.end.toISOString()).toBe('2027-03-14T08:00:00.000Z'); // 04:00 EDT
  });

  it('el domingo del cambio de otoño (2026-11-01) el tramo 00:00–04:00 dura 5 horas reales', () => {
    const sunday: WeeklyRange[] = [{ weekday: 7, startMinute: 0, durationMinutes: 4 * 60 }];
    const [w] = openWindows(sunday, '2026-11-01', 1);
    expect(w!.start.toISOString()).toBe('2026-11-01T04:00:00.000Z'); // 00:00 EDT
    expect(w!.end.toISOString()).toBe('2026-11-01T09:00:00.000Z'); // 04:00 EST
  });

  it('un tramo que empieza en la hora que no existe (02:00 de primavera) empieza al saltar el reloj', () => {
    const sunday: WeeklyRange[] = [{ weekday: 7, startMinute: 2 * 60, durationMinutes: 2 * 60 }];
    const [w] = openWindows(sunday, '2027-03-14', 1);
    expect(w!.start.toISOString()).toBe('2027-03-14T07:00:00.000Z'); // 03:00 EDT
    expect(w!.end.toISOString()).toBe('2027-03-14T08:00:00.000Z'); // 04:00 EDT
  });
});

describe('freeIntervals y canBook: lo ocupado no está disponible', () => {
  const day: Interval[] = [{ start: iso('2026-12-14T14:00:00Z'), end: iso('2026-12-14T22:00:00Z') }]; // 09:00–17:00 EST
  const busy: Interval[] = [{ start: iso('2026-12-14T16:00:00Z'), end: iso('2026-12-14T18:00:00Z') }]; // 11:00–13:00

  it('resta los bloqueos y las reservas (con su margen)', () => {
    expect(show(freeIntervals(day, busy))).toEqual([
      '2026-12-14T14:00:00.000Z→2026-12-14T16:00:00.000Z',
      '2026-12-14T18:00:00.000Z→2026-12-14T22:00:00.000Z',
    ]);
  });

  it('se puede reservar dentro del horario, en tramos de 30 minutos, sin pisar lo ocupado', () => {
    expect(canBook({ start: iso('2026-12-14T14:00:00Z'), end: iso('2026-12-14T16:00:00Z') }, day, busy)).toBe(true);
    expect(canBook({ start: iso('2026-12-14T15:00:00Z'), end: iso('2026-12-14T17:00:00Z') }, day, busy)).toBe(false); // pisa 11:00
    expect(canBook({ start: iso('2026-12-14T13:00:00Z'), end: iso('2026-12-14T15:00:00Z') }, day, busy)).toBe(false); // fuera del horario
    expect(canBook({ start: iso('2026-12-14T14:15:00Z'), end: iso('2026-12-14T15:15:00Z') }, day, busy)).toBe(false); // no es tramo de 30
    expect(canBook({ start: iso('2026-12-14T15:00:00Z'), end: iso('2026-12-14T15:00:00Z') }, day, busy)).toBe(false); // vacío
  });
});

describe('margen entre reservas', () => {
  it('por defecto 1 hora en locaciones y 0 en servicios; de 0 a 8 horas, de 30 en 30', () => {
    expect(BUFFER_DEFAULT_MINUTES).toEqual({ location: 60, service: 0 });
    expect(isValidBuffer(0)).toBe(true);
    expect(isValidBuffer(480)).toBe(true);
    expect(isValidBuffer(90)).toBe(true);
    expect(isValidBuffer(45)).toBe(false);
    expect(isValidBuffer(510)).toBe(false);
  });

  it('una reserva bloquea hasta su fin más el margen', () => {
    expect(blockedUntil(iso('2026-12-14T18:00:00Z'), 60).toISOString()).toBe('2026-12-14T19:00:00.000Z');
  });
});
