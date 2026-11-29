import { describe, expect, it } from 'vitest';
import {
  daysBetween, daysInMonth, monthsPresent, projectMonthGross, type PacedBooking,
} from '@/lib/pickup';

const book = (
  checkIn: string, nights: number, income: number, bookingDate?: string,
): PacedBooking => ({ checkIn, nights, income, bookingDate });

const backFrom = (month: string, days: number) =>
  new Date(Date.parse(`${month}-01T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/**
 * A closed month of 30 or 31 nights that ends up ~20 nights sold, of which 12
 * were on the books 40 days out. So 40 days out there were ~19 vacant nights
 * and 8 of them went on to fill: a fill rate near 0.42.
 */
function closedMonth(month: string): PacedBooking[] {
  return [
    book(`${month}-02`, 6, 1200, backFrom(month, 70)),
    book(`${month}-10`, 6, 1200, backFrom(month, 50)),
    // Booked after the 40-day mark — the pickup a projection has to anticipate
    book(`${month}-18`, 4, 800, backFrom(month, 20)),
    book(`${month}-24`, 4, 800, `${month}-05`),
  ];
}

const HISTORY = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09']
  .flatMap(closedMonth);

describe('calendar arithmetic', () => {
  it('counts days forward', () => expect(daysBetween('2026-11-29', '2026-12-01')).toBe(2));
  it('counts days backward as negative', () =>
    expect(daysBetween('2026-12-15', '2026-12-01')).toBe(-14));
  it('crosses a leap day exactly', () =>
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2));

  it('knows the length of a month', () => {
    expect(daysInMonth('2026-12')).toBe(31);
    expect(daysInMonth('2026-11')).toBe(30);
    expect(daysInMonth('2026-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
  });

  it('lists the months with bookings', () =>
    expect(monthsPresent(closedMonth('2026-04'))).toEqual(['2026-04']));
});

describe('the allowance is vacancy priced at this month’s rate', () => {
  // 40 days before December, with two December stays already sold:
  // 10 nights at $2,400 -> ADR $240, 21 nights vacant
  const asOf = backFrom('2026-12', 40);
  const december = [
    book('2026-12-04', 5, 1200, backFrom('2026-12', 80)),
    book('2026-12-14', 5, 1200, backFrom('2026-12', 60)),
  ];
  const est = projectMonthGross([...HISTORY, ...december], '2026-12', asOf)!;

  it('reads the nights already sold', () => expect(est.bookedNights).toBe(10));
  it('reads the nights still to sell', () => expect(est.vacantNights).toBe(21));

  it('takes the rate from this month’s own bookings', () => expect(est.adr).toBeCloseTo(240, 6));

  it('is vacancy times fill rate times that rate', () =>
    expect(est.allowance).toBeCloseTo(est.vacantNights * est.fillRate * est.adr, 6));

  it('adds the allowance to what is sold', () =>
    expect(est.projected).toBeCloseTo(est.onBooks + est.allowance, 6));

  it('projects above what is already sold', () =>
    expect(est.projected).toBeGreaterThan(est.onBooks));

  it('averages the fill rate over the closed months', () => expect(est.basis).toBe(6));

  it('reports how far out the month is', () => expect(est.daysOut).toBe(40));
});

/**
 * The property the ratio model could not give: a month cannot project past the
 * money it could physically earn, because the allowance is bounded by the
 * nights left to sell.
 */
describe('bounded by the calendar', () => {
  const asOf = backFrom('2026-12', 40);

  it('never projects more than every night at this month’s rate', () => {
    const december = [book('2026-12-04', 5, 1200, backFrom('2026-12', 80))];
    const est = projectMonthGross([...HISTORY, ...december], '2026-12', asOf)!;
    expect(est.projected).toBeLessThanOrEqual(est.adr * daysInMonth('2026-12') + 1e-6);
  });

  it('adds nothing to a month with no nights left', () => {
    const full = [book('2026-12-01', 31, 7440, backFrom('2026-12', 80))];
    const est = projectMonthGross([...HISTORY, ...full], '2026-12', asOf)!;
    expect(est.vacantNights).toBe(0);
    expect(est.allowance).toBe(0);
    expect(est.projected).toBe(est.onBooks);
  });

  it('keeps the fill rate a share, never more than all of the vacancy', () => {
    const december = [book('2026-12-04', 5, 1200, backFrom('2026-12', 80))];
    const est = projectMonthGross([...HISTORY, ...december], '2026-12', asOf)!;
    expect(est.fillRate).toBeGreaterThanOrEqual(0);
    expect(est.fillRate).toBeLessThanOrEqual(1);
  });

  it('never projects below what is already sold', () => {
    const december = [book('2026-12-04', 5, 1200, backFrom('2026-12', 80))];
    const est = projectMonthGross([...HISTORY, ...december], '2026-12', asOf)!;
    expect(est.projected).toBeGreaterThanOrEqual(est.onBooks);
  });
});

describe('the allowance shrinks as the month approaches', () => {
  const december = [
    book('2026-12-04', 5, 1200, backFrom('2026-12', 80)),
    book('2026-12-14', 5, 1200, backFrom('2026-12', 60)),
  ];
  const far = projectMonthGross([...HISTORY, ...december], '2026-12', backFrom('2026-12', 40))!;
  const near = projectMonthGross([...HISTORY, ...december], '2026-12', backFrom('2026-12', 5))!;

  // Less time left to sell the same vacancy, so history fills less of it
  it('expects less pickup nearer the month', () =>
    expect(near.fillRate).toBeLessThanOrEqual(far.fillRate));

  it('leaves what is already sold unchanged either way', () =>
    expect(near.onBooks).toBe(far.onBooks));
});

describe('adding a booking moves the projection', () => {
  const asOf = backFrom('2026-12', 40);
  const base = [book('2026-12-04', 5, 1200, backFrom('2026-12', 80))];

  it('rises when another stay is sold', () => {
    const before = projectMonthGross([...HISTORY, ...base], '2026-12', asOf)!;
    const after = projectMonthGross(
      [...HISTORY, ...base, book('2026-12-20', 4, 1000, asOf)], '2026-12', asOf)!;
    expect(after.projected).toBeGreaterThan(before.projected);
    expect(after.onBooks - before.onBooks).toBe(1000);
  });

  it('takes nights out of the vacancy as they sell', () => {
    const before = projectMonthGross([...HISTORY, ...base], '2026-12', asOf)!;
    const after = projectMonthGross(
      [...HISTORY, ...base, book('2026-12-20', 4, 1000, asOf)], '2026-12', asOf)!;
    expect(after.vacantNights).toBe(before.vacantNights - 4);
  });

  // A night two stays both claim is one night of vacancy consumed, not two
  it('counts a double-booked night once against the vacancy', () => {
    const clashing = projectMonthGross(
      [...HISTORY, ...base, book('2026-12-04', 5, 1100, asOf)], '2026-12', asOf)!;
    const clean = projectMonthGross([...HISTORY, ...base], '2026-12', asOf)!;
    expect(clashing.bookedNights).toBe(clean.bookedNights);
  });
});

describe('when it declines to answer', () => {
  const asOf = backFrom('2026-12', 40);

  // The rate has to come from the month's own bookings, and there are none
  it('declines for a month with nothing sold yet', () =>
    expect(projectMonthGross(HISTORY, '2026-12', asOf)).toBeNull());

  it('declines with too few closed months to average', () =>
    expect(projectMonthGross(
      [...closedMonth('2026-09'), book('2026-12-04', 5, 1200, backFrom('2026-12', 80))],
      '2026-12', asOf,
    )).toBeNull());

  it('declines where the closed months carry no booking dates', () => {
    const undated = ['2026-04', '2026-05', '2026-06', '2026-07']
      .flatMap(m => [book(`${m}-02`, 6, 1200), book(`${m}-12`, 6, 1200)]);
    expect(projectMonthGross(
      [...undated, book('2026-12-04', 5, 1200, backFrom('2026-12', 80))], '2026-12', asOf,
    )).toBeNull();
  });

  it('ignores a closed month that earned nothing', () => {
    const withEmpty = [...HISTORY, book('2026-03-10', 3, 0, backFrom('2026-03', 50)),
      book('2026-12-04', 5, 1200, backFrom('2026-12', 80))];
    expect(projectMonthGross(withEmpty, '2026-12', asOf)!.basis).toBe(6);
  });

  it('never compares a month against itself or a later one', () =>
    expect(projectMonthGross(
      [...HISTORY, book('2026-12-04', 5, 1200, backFrom('2026-12', 80))], '2026-12', asOf,
    )!.basis).toBe(6));

  it('declines on an empty book', () =>
    expect(projectMonthGross([], '2026-12', asOf)).toBeNull());
});
