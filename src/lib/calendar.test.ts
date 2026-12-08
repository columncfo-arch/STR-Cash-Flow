import { describe, expect, it } from 'vitest';
import { daysInMonth, firstWeekday, monthCalendar, type CalendarStay } from '@/lib/calendar';

const stay = (checkIn: string, nights: number, income = 600, guestName = 'Guest'): CalendarStay =>
  ({ checkIn, nights, income, guestName });

const occupiedDays = (m: ReturnType<typeof monthCalendar>) =>
  m.nights.filter(n => n.occupied).map(n => n.day);

describe('the shape of a month', () => {
  it('counts its nights', () => {
    expect(daysInMonth('2026-12')).toBe(31);
    expect(daysInMonth('2026-11')).toBe(30);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
  });

  // 1 December 2026 is a Tuesday
  it('knows the weekday it opens on', () => expect(firstWeekday('2026-12')).toBe(2));

  it('leaves that many squares empty before the first', () =>
    expect(monthCalendar([], '2026-12').leading).toBe(2));

  it('lays out one square per night', () =>
    expect(monthCalendar([], '2026-12').nights).toHaveLength(31));

  it('numbers them from one', () => {
    const c = monthCalendar([], '2026-12');
    expect(c.nights[0]).toMatchObject({ day: 1, date: '2026-12-01' });
    expect(c.nights[30]).toMatchObject({ day: 31, date: '2026-12-31' });
  });
});

describe('placing stays on the grid', () => {
  it('fills the nights a stay covers', () =>
    expect(occupiedDays(monthCalendar([stay('2026-12-10', 3)], '2026-12'))).toEqual([10, 11, 12]));

  // Check-out morning is not a night stayed
  it('leaves the morning the guest leaves open', () =>
    expect(monthCalendar([stay('2026-12-10', 3)], '2026-12').nights[12].occupied).toBe(false));

  it('prices each night at the stay’s rate', () => {
    const c = monthCalendar([stay('2026-12-10', 3, 900)], '2026-12');
    expect(c.nights[9].rate).toBeCloseTo(300, 6);
    expect(c.nights[11].rate).toBeCloseTo(300, 6);
  });

  it('names the guest on each of their nights', () =>
    expect(monthCalendar([stay('2026-12-10', 2, 600, 'Dana')], '2026-12').nights[10].guest)
      .toBe('Dana'));

  it('leaves an unsold night empty', () => {
    const n = monthCalendar([stay('2026-12-10', 2)], '2026-12').nights[0];
    expect(n.occupied).toBe(false);
    expect(n.rate).toBeNull();
    expect(n.guest).toBe('');
  });

  /**
   * The case a month-scoped list of bookings drops: a stay that began last
   * month is still in the property on the first of this one.
   */
  it('shows a stay that started in the previous month', () =>
    expect(occupiedDays(monthCalendar([stay('2026-11-29', 4)], '2026-12'))).toEqual([1, 2]));

  it('shows only the part of a stay that runs past the month end', () =>
    expect(occupiedDays(monthCalendar([stay('2026-12-30', 4)], '2026-12'))).toEqual([30, 31]));

  it('ignores a stay nowhere near the month', () =>
    expect(occupiedDays(monthCalendar([stay('2026-07-10', 3)], '2026-12'))).toEqual([]));

  it('skips a zero-income row, those standing in for cancellations', () =>
    expect(occupiedDays(monthCalendar([stay('2026-12-10', 3, 0)], '2026-12'))).toEqual([]));

  it('treats a stay with no nights recorded as one night', () =>
    expect(occupiedDays(monthCalendar([stay('2026-12-10', 0)], '2026-12'))).toEqual([10]));
});

describe('how full the month reads', () => {
  it('counts the nights sold', () =>
    expect(monthCalendar([stay('2026-12-10', 3), stay('2026-12-20', 2)], '2026-12').booked)
      .toBe(5));

  it('turns that into a share of the month', () =>
    expect(monthCalendar([stay('2026-12-01', 31, 9300)], '2026-12').occupancyPct)
      .toBeCloseTo(100, 6));

  it('reads empty for a month with nothing in it', () =>
    expect(monthCalendar([], '2026-12').occupancyPct).toBe(0));

  // A night two stays claim is one night of one property
  it('counts a double-booked night once', () =>
    expect(monthCalendar([stay('2026-12-10', 3), stay('2026-12-11', 1)], '2026-12').booked)
      .toBe(3));
});

// ─── What the empty nights were worth ────────────────────────────────────────

import { vacancyAcross, vacancyValue } from '@/lib/calendar';

/** December 2026: 31 nights, 10 sold at $300. Today is the 11th. */
const DEC = () => monthCalendar([
  stay('2026-12-01', 5, 1500),   // 1–5 sold
  stay('2026-12-08', 5, 1500),   // 8–12 sold
], '2026-12');

describe('pricing a month’s empty nights', () => {
  const v = vacancyValue(DEC(), '2026-12-11');

  it('takes the rate the sold nights fetched', () => expect(v.adr).toBeCloseTo(300, 6));

  /**
   * The distinction that keeps the figure honest. Nights 6, 7 and 10 are gone;
   * 13 onward are still inventory. Adding them together would report a month
   * that has not finished selling as a loss.
   */
  it('counts only the empty nights already past as lost', () => {
    // 6, 7, and 10 — the 8th to the 12th are sold, so only 6, 7 before today
    expect(v.lostNights).toBe(2);
  });

  it('counts the empty nights from today on as still to sell', () =>
    // 13–31 is 19 nights
    expect(v.openNights).toBe(19));

  it('accounts for every night of the month', () => {
    const sold = DEC().booked;
    expect(sold + v.lostNights + v.openNights).toBe(31);
  });

  it('values the lost nights at that rate', () => expect(v.lost).toBeCloseTo(2 * 300, 6));
  it('values the nights still to sell at it too', () =>
    expect(v.open).toBeCloseTo(19 * 300, 6));

  it('treats today itself as still sellable', () => {
    const atStart = vacancyValue(DEC(), '2026-12-06');
    // The 6th is empty and is today, so it belongs to what is left to sell
    expect(atStart.lostNights).toBe(0);
  });

  it('calls the whole month lost once it is over', () => {
    const after = vacancyValue(DEC(), '2027-01-01');
    expect(after.openNights).toBe(0);
    expect(after.lostNights).toBe(21);
  });
});

describe('a month that sold nothing', () => {
  const empty = monthCalendar([], '2026-12');

  it('reports its nights but no money of its own', () => {
    const v = vacancyValue(empty, '2027-01-01');
    expect(v.lostNights).toBe(31);
    expect(v.adr).toBeNull();
    expect(v.lost).toBeNull();
  });

  it('is priced at the window’s rate when one is offered', () => {
    const v = vacancyValue(empty, '2027-01-01', 250);
    expect(v.adr).toBe(250);
    expect(v.lost).toBeCloseTo(31 * 250, 6);
  });
});

describe('adding the months up', () => {
  const cals = [
    monthCalendar([stay('2026-11-01', 10, 2000)], '2026-11'),  // 10 nights at $200
    DEC(),                                                      // 10 nights at $300
  ];
  const v = vacancyAcross(cals, '2026-12-11');

  it('sums the lost nights across them', () =>
    // November: 30 − 10 = 20, all past. December: 2
    expect(v.lostNights).toBe(22));

  it('sums the nights still to sell', () => expect(v.openNights).toBe(19));

  it('rates the window over every sold night, not by averaging months', () =>
    // 10 nights at $200 and 10 at $300
    expect(v.adr).toBeCloseTo(250, 6));

  it('prices each month at its own rate where it has one', () => {
    // November's 20 lost at $200, December's 2 at $300
    expect(v.lost).toBeCloseTo(20 * 200 + 2 * 300, 6);
  });

  it('reports no money at all where nothing anywhere sold', () => {
    const none = vacancyAcross([monthCalendar([], '2026-11')], '2027-01-01');
    expect(none.adr).toBeNull();
    expect(none.lost).toBeNull();
    expect(none.lostNights).toBe(30);
  });
});

describe('arrivals and departures', () => {
  const stay = (over: Partial<CalendarStay> = {}): CalendarStay => ({
    id: 'b1', checkIn: '2026-03-04', nights: 3, income: 600, guestName: 'Ada', ...over,
  });

  it('marks the first night as the arrival and nothing else', () => {
    const cal = monthCalendar([stay()], '2026-03');
    expect(cal.nights[3].arrival?.guest).toBe('Ada');   // the 4th
    expect(cal.nights[4].arrival).toBeUndefined();      // the 5th
    expect(cal.nights[5].arrival).toBeUndefined();      // the 6th
  });

  it('marks the morning after the last night as the departure', () => {
    const cal = monthCalendar([stay()], '2026-03');
    // Three nights from the 4th: the 4th, 5th and 6th. They leave on the 7th.
    expect(cal.nights[6].departure?.guest).toBe('Ada');
    expect(cal.nights[6].occupied).toBe(false);
  });

  it('carries both ends of the stay on every night of it', () => {
    const cal = monthCalendar([stay()], '2026-03');
    for (const i of [3, 4, 5]) {
      expect(cal.nights[i].stay).toMatchObject({
        id: 'b1', checkIn: '2026-03-04', checkOut: '2026-03-07', nights: 3, income: 600,
      });
    }
  });

  it('puts a same-day turnover’s arrival and departure on one square', () => {
    const cal = monthCalendar(
      [stay(), stay({ id: 'b2', checkIn: '2026-03-07', nights: 2, guestName: 'Grace' })],
      '2026-03',
    );
    const seventh = cal.nights[6];
    expect(seventh.departure?.guest).toBe('Ada');
    expect(seventh.arrival?.guest).toBe('Grace');
    expect(seventh.occupied).toBe(true);
  });

  it('shows a departure for a stay that began in the month before', () => {
    const cal = monthCalendar([stay({ checkIn: '2026-02-27', nights: 2 })], '2026-03');
    expect(cal.nights[0].departure?.guest).toBe('Ada');  // the 1st
    expect(cal.nights[0].occupied).toBe(false);
  });

  it('leaves the departure off the grid when it falls in the next month', () => {
    const cal = monthCalendar([stay({ checkIn: '2026-03-30', nights: 2 })], '2026-03');
    expect(cal.nights[30].occupied).toBe(true);          // the 31st
    expect(cal.nights.some(n => n.departure)).toBe(false);
  });
});
