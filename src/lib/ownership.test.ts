import { describe, expect, it } from 'vitest';
import { ownedMonthsIn, ownsMonth, pitiMonthsIn } from '@/lib/ownership';

/** Bought the month the tenancy starts. */
const BOUGHT_JUNE = { ownedFrom: '2026-06' };

describe('whether a month was yours to pay for', () => {
  it('is yours from the month you bought', () =>
    expect(ownsMonth(BOUGHT_JUNE, '2026-06')).toBe(true));

  it('is not yours before it', () => {
    expect(ownsMonth(BOUGHT_JUNE, '2026-05')).toBe(false);
    expect(ownsMonth(BOUGHT_JUNE, '2026-01')).toBe(false);
  });

  it('stays yours in later years', () =>
    expect(ownsMonth(BOUGHT_JUNE, '2028-03')).toBe(true));

  it('stops at a sale', () => {
    const sold = { ownedFrom: '2026-06', ownedUntil: '2027-05' };
    expect(ownsMonth(sold, '2027-05')).toBe(true);
    expect(ownsMonth(sold, '2027-06')).toBe(false);
  });

  // A property that says nothing behaves exactly as it did before
  it('is always yours when nothing is recorded', () => {
    expect(ownsMonth({}, '2019-01')).toBe(true);
    expect(ownsMonth({}, '2099-12')).toBe(true);
  });
});

describe('months of a year owned', () => {
  it('counts from the month of purchase', () =>
    expect(ownedMonthsIn(BOUGHT_JUNE, 2026)).toBe(7));

  it('counts a whole year once owned throughout', () =>
    expect(ownedMonthsIn(BOUGHT_JUNE, 2027)).toBe(12));

  it('counts none in a year before owning', () =>
    expect(ownedMonthsIn(BOUGHT_JUNE, 2025)).toBe(0));

  it('counts twelve when nothing is recorded', () =>
    expect(ownedMonthsIn({}, 2026)).toBe(12));
});

/**
 * The reported case: a long-let bought in June 2026, $3,000 rent against
 * $2,099 of mortgage. Seven months of rent is $21,000; charged twelve months
 * of mortgage it read −$4,188, and charged the seven it owes it reads +$6,307,
 * which is the $901 a month the owner expected.
 */
describe('the mortgage months of a year', () => {
  it('charges only the months owned', () =>
    expect(pitiMonthsIn(BOUGHT_JUNE, 2026, 12)).toBe(7));

  it('turns the reported loss into the expected profit', () => {
    const rent = 7 * 3000;
    const twelve = 12 * 2099;
    const owed = pitiMonthsIn(BOUGHT_JUNE, 2026, 12) * 2099;
    expect(rent - twelve).toBe(-4188);
    expect(rent - owed).toBe(6307);
    expect((rent - owed) / 7).toBeCloseTo(901, 0);
  });

  it('still stops at the months of a year that have happened', () =>
    // Owned all year, but only six months have run
    expect(pitiMonthsIn({}, 2026, 6)).toBe(6));

  it('takes whichever of the two bites harder', () => {
    // Bought in June, and only four months of the year have run
    expect(pitiMonthsIn(BOUGHT_JUNE, 2026, 4)).toBe(0);
    expect(pitiMonthsIn(BOUGHT_JUNE, 2026, 8)).toBe(3);
  });

  it('charges every elapsed month when nothing is recorded', () =>
    expect(pitiMonthsIn({}, 2026, 12)).toBe(12));
});
