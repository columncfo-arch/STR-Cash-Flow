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
