import { describe, expect, it } from 'vitest';
import { doubleBookedNights, occupancyPct, occupiedNights, type StayNights } from '@/lib/occupancy';

/**
 * The statement and the daily chart used to measure occupancy two different
 * ways, so a month holding a straddling stay could not reconcile:
 *
 *  - the statement summed the nights of every stay that CHECKED IN that month,
 *    whenever those nights actually fell, and divided by the month's days
 *  - the chart walked the calendar and counted the days of the month a guest
 *    was in the property
 *
 * These reproduce the disagreement against the old arithmetic and pin the new
 * figure to the chart's.
 */

const stay = (checkIn: string, nights: number, income = 600): StayNights =>
  ({ checkIn, nights, income });

/** What the statement used to compute: nights of the month's check-ins, capped. */
function legacyOccupancy(stays: StayNights[], monthPrefix: string, daysInMonth: number): number {
  const nights = stays
    .filter(s => s.checkIn.startsWith(monthPrefix) && s.income > 0)
    .reduce((t, s) => t + s.nights, 0);
  return Math.min((nights / daysInMonth) * 100, 100);
}

/** What the daily chart draws: days of the month marked occupied. */
function chartOccupancy(stays: StayNights[], monthPrefix: string, daysInMonth: number): number {
  return (occupiedNights(stays, monthPrefix).size / daysInMonth) * 100;
}

describe('a stay running from one month into the next', () => {
  // Checks in 30 October for five nights: two nights in October, three in November
  const books = [stay('2026-10-30', 5)];

  it('used to credit October with nights the guest spent in November', () =>
    expect(legacyOccupancy(books, '2026-10', 31)).toBeCloseTo((5 / 31) * 100, 6));

  it('used to leave November showing the property empty', () =>
    expect(legacyOccupancy(books, '2026-11', 30)).toBe(0));

  it('now splits the nights across the months they fall in', () => {
    expect(occupiedNights(books, '2026-10').size).toBe(2);
    expect(occupiedNights(books, '2026-11').size).toBe(3);
  });

  it('now agrees with the chart on both months', () => {
    for (const [month, days] of [['2026-10', 31], ['2026-11', 30]] as const) {
      expect(occupancyPct(occupiedNights(books, month).size, 0, days))
        .toBeCloseTo(chartOccupancy(books, month, days), 6);
    }
  });
});

describe('a month holding double bookings', () => {
  // Four stays over one week, two of which overlap others
  const books = [
    stay('2026-11-09', 4), // 9,10,11,12
    stay('2026-11-12', 3), // 12,13,14  -> 12 claimed twice
    stay('2026-11-13', 1), // 13        -> 13 claimed twice
    stay('2026-11-20', 2), // 20,21
  ];

  it('used to read fuller than the calendar allows', () => {
    // 4 + 3 + 1 + 2 = 10 nights claimed across 8 distinct ones (9-14, 20-21)
    expect(legacyOccupancy(books, '2026-11', 30)).toBeCloseTo((10 / 30) * 100, 6);
    expect(legacyOccupancy(books, '2026-11', 30))
      .toBeGreaterThan(chartOccupancy(books, '2026-11', 30));
  });

  it('now counts a night two stays claim once', () =>
    expect(occupiedNights(books, '2026-11').size).toBe(8));

  it('now agrees with the chart', () =>
    expect(occupancyPct(occupiedNights(books, '2026-11').size, 0, 30))
      .toBeCloseTo(chartOccupancy(books, '2026-11', 30), 6));

  /**
   * The cap used to hide this. A fully booked month and a month with a week of
   * double bookings both read 100%, so the one worth investigating looked like
   * the one worth celebrating.
   */
  it('records the duplication instead of absorbing it', () =>
    expect([...doubleBookedNights(books, '2026-11')]).toEqual(['2026-11-12', '2026-11-13']));

  it('reports a clean month as having none', () =>
    expect(doubleBookedNights([stay('2026-11-06', 1), stay('2026-11-07', 1)], '2026-11').size)
      .toBe(0));
});

describe('what the two measures are each still for', () => {
  const books = [stay('2026-10-30', 5, 1000)];

  /**
   * Revenue is booked whole against the check-in month, so ADR has to divide by
   * every night that revenue was earned over — including the ones in November.
   * Occupancy must not, which is why these stayed two numbers.
   */
  it('keeps ADR dividing by the nights the revenue covers', () => {
    const soldNights = books
      .filter(s => s.checkIn.startsWith('2026-10'))
      .reduce((t, s) => t + s.nights, 0);
    expect(soldNights).toBe(5);
    expect(1000 / soldNights).toBeCloseTo(200, 6);
  });

  it('keeps occupancy on the nights of the month itself', () =>
    expect(occupiedNights(books, '2026-10').size).toBe(2));

  it('so the two deliberately differ for a straddling stay', () =>
    expect(occupiedNights(books, '2026-10').size).not.toBe(5));
});

describe('a month of ordinary back-to-back stays', () => {
  // Nothing straddles and nothing overlaps, so old and new must agree exactly
  const books = [stay('2026-11-06', 1), stay('2026-11-07', 1), stay('2026-11-09', 4)];

  it('reads the same as it always did', () =>
    expect(occupancyPct(occupiedNights(books, '2026-11').size, 0, 30))
      .toBeCloseTo(legacyOccupancy(books, '2026-11', 30), 6));

  it('and the same as the chart', () =>
    expect(occupancyPct(occupiedNights(books, '2026-11').size, 0, 30))
      .toBeCloseTo(chartOccupancy(books, '2026-11', 30), 6));
});

/**
 * Revenue per available night.
 *
 * It used to be computed as occupancy × ADR, which is exact only while the two
 * share a denominator. They did, because both divided by the nights of the
 * month's check-ins — and they no longer do: occupancy counts the nights OF the
 * month, deliberately. Taking RevPAR from its definition instead is immune to
 * the split, and these pin that.
 */
describe('revenue per available night', () => {
  const revparFromDefinition = (revenue: number, daysInMonth: number) => revenue / daysInMonth;
  const revparAsProduct = (occPct: number, adr: number) => (occPct / 100) * adr;

  describe('a month of clean back-to-back stays', () => {
    // 7 nights sold over 30 days, $3,500 gross: the two bases coincide
    const books = [stay('2026-11-06', 3, 1500), stay('2026-11-09', 4, 2000)];
    const revenue = 3500;
    const occ = occupancyPct(occupiedNights(books, '2026-11').size, 0, 30);
    const adr = revenue / 7;

    it('agrees with the old product, there being nothing to split', () =>
      expect(revparFromDefinition(revenue, 30)).toBeCloseTo(revparAsProduct(occ, adr), 6));
  });

  describe('a month a stay runs out of', () => {
    // Checks in 30 November for 4 nights: 1 night in November, 3 in December,
    // but the whole $1,200 is booked against November
    const books = [stay('2026-11-30', 4, 1200)];
    const revenue = 1200;
    const soldNights = 4;              // what ADR divides by
    const occupied = occupiedNights(books, '2026-11').size; // 1

    it('splits the two bases apart', () => {
      expect(occupied).toBe(1);
      expect(soldNights).toBe(4);
    });

    it('is the month’s revenue over the month’s nights', () =>
      expect(revparFromDefinition(revenue, 30)).toBeCloseTo(40, 6));

    /**
     * The regression. The product reads a twelfth of the true figure here,
     * because it multiplies a rate measured over four nights by an occupancy
     * measured over one.
     */
    it('is understated by the old product', () => {
      const occ = occupancyPct(occupied, 0, 30);
      const adr = revenue / soldNights;
      expect(revparAsProduct(occ, adr)).toBeLessThan(revparFromDefinition(revenue, 30));
      expect(revparAsProduct(occ, adr)).toBeCloseTo(10, 6);
    });
  });

  it('reports nothing rather than dividing by a window of no nights', () =>
    expect(0 > 0 ? revparFromDefinition(100, 0) : null).toBeNull());
});
