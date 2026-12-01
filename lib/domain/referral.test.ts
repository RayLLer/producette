import { describe, expect, it } from 'vitest';
import {
  REFERRAL_WINDOW_DAYS,
  encodeReferralCookie,
  isReferralCode,
  pickReferral,
  referralCodeFrom,
  parseReferralCookie,
} from './referral';

const DAY = 24 * 60 * 60 * 1000;
const created = new Date('2026-12-10T15:00:00Z');

describe('código del enlace propio', () => {
  it('formato: minúsculas y números, de 8 a 16', () => {
    expect(isReferralCode('ab3k9mzq2w')).toBe(true);
    expect(isReferralCode('0f3a9c2d1e')).toBe(true); // backfill hex of the migration
    expect(isReferralCode('AB3K9MZQ2W')).toBe(false);
    expect(isReferralCode('short')).toBe(false);
    expect(isReferralCode('../../etc')).toBe(false);
    expect(isReferralCode('a'.repeat(17))).toBe(false);
  });

  it('se genera con 10 caracteres sin letras que se confunden', () => {
    const code = referralCodeFrom(new Uint8Array([0, 1, 2, 30, 31, 62, 100, 200, 254, 255]));
    expect(code).toHaveLength(10);
    expect(isReferralCode(code)).toBe(true);
    expect(code).not.toMatch(/[ilo01]/);
  });
});

describe('cookie del clic', () => {
  it('guarda el código y la hora del clic', () => {
    const value = encodeReferralCookie({ code: 'ab3k9mzq2w', clickedAt: created });
    expect(parseReferralCookie(value)).toEqual({ code: 'ab3k9mzq2w', clickedAt: created });
  });

  it('un valor alterado o vacío no cuenta', () => {
    expect(parseReferralCookie(undefined)).toBeNull();
    expect(parseReferralCookie('')).toBeNull();
    expect(parseReferralCookie('ab3k9mzq2w')).toBeNull();
    expect(parseReferralCookie('ab3k9mzq2w.nope')).toBeNull();
    expect(parseReferralCookie('BAD.1765378800000')).toBeNull();
  });
});

describe('pickReferral: qué enlace cuenta al registrarse', () => {
  const base = { accountCreatedAt: created, firstOnboarding: true, alreadyReferred: false };

  it('un clic antes del registro, dentro de 30 días, cuenta', () => {
    const clicks = [{ code: 'hostuno01', clickedAt: new Date(created.getTime() - 2 * DAY) }];
    expect(pickReferral({ ...base, clicks })).toBe('hostuno01');
  });

  it('justo en el límite de 30 días cuenta; un minuto después, no', () => {
    const limit = new Date(created.getTime() - REFERRAL_WINDOW_DAYS * DAY);
    expect(pickReferral({ ...base, clicks: [{ code: 'hostuno01', clickedAt: limit }] })).toBe('hostuno01');
    const late = new Date(limit.getTime() - 60_000);
    expect(pickReferral({ ...base, clicks: [{ code: 'hostuno01', clickedAt: late }] })).toBeNull();
  });

  it('gana el último enlace abierto antes del registro', () => {
    const clicks = [
      { code: 'hostuno01', clickedAt: new Date(created.getTime() - 5 * DAY) },
      { code: 'hostdos02', clickedAt: new Date(created.getTime() - 1 * DAY) },
    ];
    expect(pickReferral({ ...base, clicks })).toBe('hostdos02');
  });

  it('un clic después de crear la cuenta no cuenta: la persona ya existía', () => {
    const clicks = [
      { code: 'hostuno01', clickedAt: new Date(created.getTime() - 1 * DAY) },
      { code: 'hostdos02', clickedAt: new Date(created.getTime() + 60_000) },
    ];
    expect(pickReferral({ ...base, clicks })).toBe('hostuno01');
  });

  it('solo en el primer registro y si la cuenta no tiene Host', () => {
    const clicks = [{ code: 'hostuno01', clickedAt: new Date(created.getTime() - DAY) }];
    expect(pickReferral({ ...base, firstOnboarding: false, clicks })).toBeNull();
    expect(pickReferral({ ...base, alreadyReferred: true, clicks })).toBeNull();
    expect(pickReferral({ ...base, clicks: [] })).toBeNull();
  });
});
