import { describe, expect, it } from 'vitest';
import {
  canCloseRequest,
  canRequest,
  closedReason,
  latestRequestDate,
  MAX_PEOPLE,
  REQUEST_MAX_HOURS,
  requestStartOptions,
  validateRequest,
} from './booking-requests';
import { wallClockToInstant } from './time-zone';

const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return wallClockToInstant(date, h! * 60 + m!);
};
// Monday 2027-03-01, noon in Miami.
const now = at('2027-03-01', '12:00');

describe('latestRequestDate', () => {
  it('is the same day 3 months later', () => {
    expect(latestRequestDate('2027-03-01')).toBe('2027-06-01');
  });
  it('clamps to the last day of a shorter month', () => {
    expect(latestRequestDate('2027-11-30')).toBe('2028-02-29');
    expect(latestRequestDate('2027-01-31')).toBe('2027-04-30');
  });
  it('crosses the year', () => {
    expect(latestRequestDate('2027-12-15')).toBe('2028-03-15');
  });
});

describe('validateRequest', () => {
  const ok = { start: at('2027-03-05', '10:00'), hours: 4, people: 10, now, minHours: 3, capacity: 20 };

  it('accepts a request inside every rule', () => {
    expect(validateRequest(ok)).toBeNull();
  });

  it('needs at least 48 h of notice (real hours, not scaled)', () => {
    expect(validateRequest({ ...ok, start: at('2027-03-03', '11:30') })).toBe('tooSoon');
    expect(validateRequest({ ...ok, start: at('2027-03-03', '12:00') })).toBeNull();
  });

  it('allows up to the day 3 months ahead, the whole day', () => {
    expect(validateRequest({ ...ok, start: at('2027-06-01', '22:00') })).toBeNull();
    expect(validateRequest({ ...ok, start: at('2027-06-02', '00:00') })).toBe('tooFar');
  });

  it('starts on a half hour', () => {
    expect(validateRequest({ ...ok, start: at('2027-03-05', '10:15') })).toBe('step');
  });

  it('asks whole hours, from the listing minimum to 24', () => {
    expect(validateRequest({ ...ok, hours: 2 })).toBe('duration');
    expect(validateRequest({ ...ok, hours: 3.5 })).toBe('duration');
    expect(validateRequest({ ...ok, hours: REQUEST_MAX_HOURS })).toBeNull();
    expect(validateRequest({ ...ok, hours: REQUEST_MAX_HOURS + 1 })).toBe('duration');
    expect(validateRequest({ ...ok, minHours: null, hours: 1 })).toBeNull();
  });

  it('keeps people between 1 and the capacity (or the general maximum without one)', () => {
    expect(validateRequest({ ...ok, people: 0 })).toBe('people');
    expect(validateRequest({ ...ok, people: 21 })).toBe('people');
    expect(validateRequest({ ...ok, people: 2.5 })).toBe('people');
    expect(validateRequest({ ...ok, capacity: null, people: MAX_PEOPLE })).toBeNull();
    expect(validateRequest({ ...ok, capacity: null, people: MAX_PEOPLE + 1 })).toBe('people');
  });
});

describe('requestStartOptions', () => {
  // Free from 09:00 to 13:00 and from 15:00 to 17:00 on Friday 2027-03-05.
  const ranges = [
    { start: at('2027-03-05', '09:00'), end: at('2027-03-05', '13:00') },
    { start: at('2027-03-05', '15:00'), end: at('2027-03-05', '17:00') },
  ];
  const label = (d: Date) => d.toISOString();

  it('lists every half hour where the whole booking fits', () => {
    const options = requestStartOptions(ranges, 3, now).map(label);
    expect(options).toEqual([at('2027-03-05', '09:00'), at('2027-03-05', '09:30'), at('2027-03-05', '10:00')].map(label));
  });

  it('includes a short range when the hours fit', () => {
    const options = requestStartOptions(ranges, 2, now).map(label);
    expect(options).toContain(at('2027-03-05', '15:00').toISOString());
    expect(options).not.toContain(at('2027-03-05', '15:30').toISOString());
  });

  it('drops starts before the 48 h notice', () => {
    const late = at('2027-03-03', '10:00'); // 48 h later is Friday 10:00
    const options = requestStartOptions(ranges, 2, late).map(label);
    expect(options[0]).toBe(at('2027-03-05', '10:00').toISOString());
  });

  it('is empty when nothing fits', () => {
    expect(requestStartOptions(ranges, 5, now)).toEqual([]);
  });
});

describe('canRequest', () => {
  const base = { isOwner: false, bookable: true, hasOpenRequest: false };
  it('allows a bookable listing of someone else', () => {
    expect(canRequest(base)).toBe('ok');
  });
  it('refuses the own listing first', () => {
    expect(canRequest({ ...base, isOwner: true, bookable: false })).toBe('ownListing');
  });
  it('refuses a listing that is not bookable', () => {
    expect(canRequest({ ...base, bookable: false })).toBe('notBookable');
  });
  it('allows one open request per listing', () => {
    expect(canRequest({ ...base, hasOpenRequest: true })).toBe('alreadyRequested');
  });
});

describe('closing a request', () => {
  const due = at('2027-03-02', '12:00');
  it('an open request can be declined or withdrawn before its deadline', () => {
    expect(canCloseRequest({ status: 'open', respondedAt: null, responseDueAt: due, now })).toBe(true);
  });
  it('an unanswered request past its deadline has expired, even before the job runs', () => {
    expect(canCloseRequest({ status: 'open', respondedAt: null, responseDueAt: due, now: at('2027-03-02', '12:00') })).toBe(false);
  });
  it('an answered request stays open after the deadline', () => {
    expect(canCloseRequest({ status: 'open', respondedAt: now, responseDueAt: due, now: at('2027-03-04', '12:00') })).toBe(true);
  });
  it('a closed request stays closed', () => {
    expect(canCloseRequest({ status: 'declined', respondedAt: now, responseDueAt: due, now })).toBe(false);
  });
});

describe('closedReason (expiry job)', () => {
  const due = at('2027-03-02', '12:00');
  const start = at('2027-03-05', '10:00');
  it('unanswered at the deadline: no response', () => {
    expect(closedReason({ respondedAt: null, responseDueAt: due, startsAt: start, now: due })).toBe('no_response');
  });
  it('answered and its date arrived: date passed', () => {
    expect(closedReason({ respondedAt: now, responseDueAt: due, startsAt: start, now: start })).toBe('date_passed');
  });
  it('still in time: nothing', () => {
    expect(closedReason({ respondedAt: null, responseDueAt: due, startsAt: start, now })).toBeNull();
    expect(closedReason({ respondedAt: now, responseDueAt: due, startsAt: start, now: at('2027-03-04', '12:00') })).toBeNull();
  });
});
