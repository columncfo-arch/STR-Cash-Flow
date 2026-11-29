import { describe, expect, it } from 'vitest';
import {
  daysBetween, finalFor, monthsPresent, onBooksAt, projectMonthGross, type PacedBooking,
} from '@/lib/pickup';

const book = (checkIn: string, bookingDate: string | undefined, income: number): PacedBooking =>
  ({ checkIn, bookingDate, income });

/**
 * A month that fills to $1,000, half of it sold 30 days before it starts.
 * Repeated across several months it gives history a stable shape to read.
 */
function monthFilling(month: string, final = 1000): PacedBooking[] {
  const first = `${month}-01`;
  return [
    // Sold well ahead: 60 days out
    book(`${month}-05`, shiftBack(first, 60), final * 0.25),
    // Sold 30 days out — cumulative 50%
    book(`${month}-12`, shiftBack(first, 30), final * 0.25),
    // Sold 10 days out — cumulative 80%
    book(`${month}-18`, shiftBack(first, 10), final * 0.30),
    // Sold during the month itself
    book(`${month}-25`, `${month}-20`, final * 0.20),
  ];
}

function shiftBack(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
}

const HISTORY = [
  ...monthFilling('2026-05'), ...monthFilling('2026-06'), ...monthFilling('2026-07'),
  ...monthFilling('2026-08'), ...monthFilling('2026-09'), ...monthFilling('2026-10'),
];

describe('counting days between two dates', () => {
  it('counts forward', () => expect(daysBetween('2026-11-29', '2026-12-01')).toBe(2));
  it('counts backward as negative', () =>
    expect(daysBetween('2026-12-15', '2026-12-01')).toBe(-14));
  it('counts nothing between a date and itself', () =>
    expect(daysBetween('2026-12-01', '2026-12-01')).toBe(0));

  // Parsed as UTC at both ends, so no local timezone can round it to the wrong day
  it('crosses a month end exactly', () =>
    expect(daysBetween('2026-11-30', '2026-12-01')).toBe(1));
  it('crosses a leap day exactly', () =>
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2));
});

describe('reading the books', () => {
  it('totals a month', () => expect(finalFor(HISTORY, '2026-05')).toBe(1000));
  it('lists the months that have bookings', () =>
    expect(monthsPresent(HISTORY)).toEqual(
      ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']));

  it('counts only what was sold by the date asked about', () =>
    expect(onBooksAt(HISTORY, '2026-05', shiftBack('2026-05-01', 30))).toBe(500));

  it('counts everything once the month is done', () =>
    expect(onBooksAt(HISTORY, '2026-05', '2026-06-01')).toBe(1000));

  // A stay with no booking date cannot be placed in the past, but is certainly
  // sold now
  it('counts an undated stay today but not in hindsight', () => {
    const mixed = [...monthFilling('2026-05'), book('2026-05-20', undefined, 400)];
    expect(onBooksAt(mixed, '2026-05', '2026-11-29', '2026-11-29')).toBe(1400);
    expect(onBooksAt(mixed, '2026-05', shiftBack('2026-05-01', 30), '2026-11-29')).toBe(500);
  });
});

describe('projecting a month still to come', () => {
  // 2 days out from December; history says ~80% is sold by 10 days out and
  // everything by the month itself, so at -2 days the share is high
  const asOf = '2026-11-29';

  it('projects above what is already on the books', () => {
    const books = [...HISTORY, book('2026-12-10', '2026-11-01', 400)];
    const est = projectMonthGross(books, '2026-12', asOf)!;
    expect(est).not.toBeNull();
    expect(est.projected).toBeGreaterThan(est.onBooks);
  });

  /**
   * The behaviour that was asked for: adding a December booking has to move the
   * projection, which a plan-based figure could never do.
   */
  it('rises when a booking is added', () => {
    const before = projectMonthGross(
      [...HISTORY, book('2026-12-10', '2026-11-01', 400)], '2026-12', asOf)!;
    const after = projectMonthGross(
      [...HISTORY, book('2026-12-10', '2026-11-01', 400), book('2026-12-20', '2026-11-28', 600)],
      '2026-12', asOf)!;
    expect(after.projected).toBeGreaterThan(before.projected);
    expect(after.onBooks - before.onBooks).toBe(600);
  });

  it('scales what is on the books by the share history expects', () => {
    const books = [...HISTORY, book('2026-12-10', '2026-11-01', 400)];
    const est = projectMonthGross(books, '2026-12', asOf)!;
    expect(est.projected).toBeCloseTo(est.onBooks / est.ratio, 6);
  });

  it('says how many months the share came from', () =>
    expect(projectMonthGross([...HISTORY, book('2026-12-10', '2026-11-01', 400)], '2026-12', asOf)!
      .basis).toBe(6));

  it('reports how far out the month is', () =>
    expect(projectMonthGross([...HISTORY, book('2026-12-10', '2026-11-01', 400)], '2026-12', asOf)!
      .daysOut).toBe(2));

  // Cancellations can pull a month below what was once on the books, but a
  // forecast that assumes they will is not a forecast of this month
  it('never projects below what is already sold', () => {
    const shrinking = [
      ...monthFilling('2026-05'), ...monthFilling('2026-06'), ...monthFilling('2026-07'),
      ...monthFilling('2026-08'),
      book('2026-12-10', '2026-11-01', 1000),
    ];
    const est = projectMonthGross(shrinking, '2026-12', asOf);
    if (est) expect(est.projected).toBeGreaterThanOrEqual(est.onBooks);
  });

  it('projects the month already under way from how far into it we are', () => {
    const books = [...HISTORY, book('2026-11-20', '2026-11-01', 700)];
    const est = projectMonthGross(books, '2026-11', '2026-11-29');
    expect(est?.daysOut).toBe(-28);
  });
});

/**
 * Where it refuses. A month far out has almost nothing sold, so dividing that
 * by an almost-zero share turns a rounding error into a confident forecast —
 * worse than the plan it would replace.
 */
describe('when history cannot answer', () => {
  it('declines at a lead time where almost nothing is normally sold', () => {
    // 200 days before June 2027, history has sold nothing at all
    const est = projectMonthGross(
      [...HISTORY, book('2027-06-10', '2026-11-01', 50)], '2027-06', '2026-11-29');
    expect(est).toBeNull();
  });

  it('declines with too few closed months to compare against', () =>
    expect(projectMonthGross(
      [...monthFilling('2026-09'), book('2026-12-10', '2026-11-01', 400)],
      '2026-12', '2026-11-29',
    )).toBeNull());

  it('declines where the closed months carry no booking dates', () => {
    const undated = ['2026-05', '2026-06', '2026-07', '2026-08'].flatMap(m => [
      book(`${m}-05`, undefined, 500), book(`${m}-15`, undefined, 500),
    ]);
    expect(projectMonthGross(
      [...undated, book('2026-12-10', '2026-11-01', 400)], '2026-12', '2026-11-29',
    )).toBeNull();
  });

  it('ignores a closed month that earned nothing', () => {
    const withEmpty = [...HISTORY, book('2026-04-10', '2026-03-01', 0),
      book('2026-12-10', '2026-11-01', 400)];
    expect(projectMonthGross(withEmpty, '2026-12', '2026-11-29')!.basis).toBe(6);
  });

  it('never compares a month against itself or against later ones', () => {
    const est = projectMonthGross(
      [...HISTORY, book('2026-12-10', '2026-11-01', 400)], '2026-12', '2026-11-29')!;
    // Only the six closed months before December, not December, not November
    expect(est.basis).toBe(6);
  });

  it('declines on an empty book', () =>
    expect(projectMonthGross([], '2026-12', '2026-11-29')).toBeNull());

  it('projects nothing from nothing sold', () => {
    const est = projectMonthGross(HISTORY, '2026-12', '2026-11-29');
    if (est) expect(est.projected).toBe(0);
  });
});
