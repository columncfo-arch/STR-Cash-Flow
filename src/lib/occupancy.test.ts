import { describe, expect, it } from 'vitest';
import { doubleBookedNights, occupancyPct, occupiedNights, type StayNights } from '@/lib/occupancy';

const stay = (checkIn: string, nights: number, income = 500): StayNights =>
  ({ checkIn, nights, income });

const count = (stays: StayNights[], month: string) => occupiedNights(stays, month).size;

describe('which nights of a month were occupied', () => {
  it('counts a stay sitting wholly inside the month', () =>
    expect(count([stay('2026-11-09', 4)], '2026-11')).toBe(4));

  it('names the nights rather than merely counting them', () =>
    expect([...occupiedNights([stay('2026-11-09', 3)], '2026-11')])
      .toEqual(['2026-11-09', '2026-11-10', '2026-11-11']));

  // Check-out day is not a night stayed: a 4-night stay from the 9th occupies
  // the 9th through the 12th and leaves on the 13th
  it('stops before the morning the guest leaves', () =>
    expect(occupiedNights([stay('2026-11-09', 4)], '2026-11').has('2026-11-13')).toBe(false));

  /**
   * The error this exists to fix. A stay checking in on 30 October for five
   * nights used to put all five into October, which both overstated October
   * and left November short of the four nights the guest was actually there.
   */
  describe('a stay running over the end of a month', () => {
    const straddle = [stay('2026-10-30', 5)];

    it('gives the first month only the nights before the boundary', () =>
      expect(count(straddle, '2026-10')).toBe(2));

    it('gives the second month the rest', () =>
      expect(count(straddle, '2026-11')).toBe(3));

    it('loses none of them between the two', () =>
      expect(count(straddle, '2026-10') + count(straddle, '2026-11')).toBe(5));
  });

  it('handles a stay running over the end of a year', () => {
    const newYear = [stay('2026-12-30', 4)];
    expect(count(newYear, '2026-12')).toBe(2);
    expect(count(newYear, '2027-01')).toBe(2);
  });

  // A double-booked night is still one night of one property
  it('counts a night two stays both claim once', () =>
    expect(count([stay('2026-11-12', 3), stay('2026-11-13', 1)], '2026-11')).toBe(3));

  it('skips a zero-income row, those standing in for cancellations', () =>
    expect(count([stay('2026-11-09', 4, 0)], '2026-11')).toBe(0));

  it('treats a stay with no nights recorded as one night', () =>
    expect(count([stay('2026-11-09', 0)], '2026-11')).toBe(1));

  it('ignores a stay with no check-in', () =>
    expect(count([stay('', 3)], '2026-11')).toBe(0));

  it('ignores a month nothing touches', () =>
    expect(count([stay('2026-11-09', 4)], '2026-07')).toBe(0));

  it('counts nothing for an empty book', () => expect(count([], '2026-11')).toBe(0));
});

describe('how full the month reads', () => {
  it('is the share of the month that was occupied', () =>
    expect(occupancyPct(15, 0, 30)).toBeCloseTo(50, 6));

  it('adds days under lease to nights sold', () =>
    expect(occupancyPct(10, 5, 30)).toBeCloseTo(50, 6));

  it('reads full for a month entirely booked', () =>
    expect(occupancyPct(30, 0, 30)).toBe(100));

  it('reads empty for a month with nothing in it', () =>
    expect(occupancyPct(0, 0, 30)).toBe(0));

  // A unit let both nightly and on a lease could in principle cover a night
  // twice; the ceiling is for that and nothing else
  it('still holds a nonsensical total to 100', () =>
    expect(occupancyPct(28, 10, 30)).toBe(100));

  it('reports nothing rather than dividing by no days', () =>
    expect(occupancyPct(5, 0, 0)).toBe(0));

  /**
   * The reconciliation itself: occupancy over distinct nights of the month is
   * the same measure the daily chart draws, so the two can no longer disagree
   * about a month holding a straddling stay.
   */
  it('agrees with counting the month’s occupied days one by one', () => {
    const books = [stay('2026-10-30', 5), stay('2026-11-08', 2), stay('2026-11-20', 3)];
    const nights = occupiedNights(books, '2026-11');
    expect(nights.size).toBe(8); // 3 + 2 + 3
    expect(occupancyPct(nights.size, 0, 30)).toBeCloseTo((8 / 30) * 100, 6);
  });
});

/**
 * One unit cannot sell a night twice, so these are always errors — a
 * cancellation nothing removed, or two channels that sold the same dates.
 * Occupancy deliberately ignores the duplication, so something has to not.
 */
describe('nights sold twice', () => {
  it('finds a night two stays both claim', () =>
    expect([...doubleBookedNights([stay('2026-11-12', 3), stay('2026-11-13', 1)], '2026-11')])
      .toEqual(['2026-11-13']));

  it('finds every night of a longer collision', () =>
    expect(doubleBookedNights([stay('2026-11-09', 4), stay('2026-11-10', 3)], '2026-11').size)
      .toBe(3));

  it('finds nothing in a cleanly turned-over month', () =>
    expect(doubleBookedNights([stay('2026-11-06', 1), stay('2026-11-07', 1)], '2026-11').size)
      .toBe(0));

  it('finds nothing where stays merely sit near each other', () =>
    expect(doubleBookedNights([stay('2026-11-06', 2), stay('2026-11-20', 2)], '2026-11').size)
      .toBe(0));

  it('ignores a cancelled row claiming the same nights', () =>
    expect(doubleBookedNights([stay('2026-11-12', 3), stay('2026-11-12', 3, 0)], '2026-11').size)
      .toBe(0));

  it('counts a night claimed three times once', () =>
    expect(doubleBookedNights(
      [stay('2026-11-12', 1), stay('2026-11-12', 1), stay('2026-11-12', 1)], '2026-11',
    ).size).toBe(1));
});
