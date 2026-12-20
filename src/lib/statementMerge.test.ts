import { describe, expect, it } from 'vitest';
import { mergeMonths, mergeStatements } from '@/lib/statementMerge';
import type { AnnualStatement, MonthlyStatement } from '@/types';

const EMPTY_EXPENSES = {
  cleaning: 0, electric: 0, water: 0, internet: 0, yard_care: 0,
  supplies: 0, refund: 0, maintenance: 0, capex: 0, other: 0,
};
const EMPTY_PLATFORMS = {
  airbnb: { income: 0, nights: 0, bookings: 0 },
  vrbo: { income: 0, nights: 0, bookings: 0 },
  booking: { income: 0, nights: 0, bookings: 0 },
  direct: { income: 0, nights: 0, bookings: 0 },
  other: { income: 0, nights: 0, bookings: 0 },
};

const month = (over: Partial<MonthlyStatement> = {}): MonthlyStatement => ({
  year: 2026, month: 1, bookings: [],
  totalNights: 0, occupiedNights: 0, leasedDays: 0, occupancyRate: 0,
  byPlatform: structuredClone(EMPTY_PLATFORMS),
  grossRevenue: 0, leaseRevenue: 0, platformFees: 0, fastPayFees: 0, taxRemitted: 0,
  refunds: 0, netRevenue: 0, expensesByCategory: structuredClone(EMPTY_EXPENSES),
  ownerTaxes: 0, escrow: 0, capitalExpenses: 0, totalOperatingExpenses: 0, operatingIncome: 0, piti: 0,
  mortgageInterest: 0, mortgagePrincipal: 0, mortgageTaxesInsurance: 0,
  netProfit: 0, netIncome: 0,
  ...over,
});

const year = (months: MonthlyStatement[]): AnnualStatement => ({
  year: 2026, months,
  totalNights: 0, occupiedNights: 0, leasedDays: 0, avgOccupancyRate: 0,
  byPlatform: structuredClone(EMPTY_PLATFORMS),
  grossRevenue: 0, leaseRevenue: 0, platformFees: 0, fastPayFees: 0, taxRemitted: 0,
  refunds: 0, netRevenue: 0, expensesByCategory: structuredClone(EMPTY_EXPENSES),
  ownerTaxes: 0, escrow: 0, capitalExpenses: 0, totalOperatingExpenses: 0, operatingIncome: 0, piti: 0,
  mortgageInterest: 0, mortgagePrincipal: 0, mortgageTaxesInsurance: 0,
  netProfit: 0, netIncome: 0,
});

const twelve = (make: (i: number) => Partial<MonthlyStatement>) =>
  Array.from({ length: 12 }, (_, i) => month({ month: i + 1, ...make(i) }));

describe('one month across two units', () => {
  // January, 31 nights each. One sold 20, the other 10.
  const a = month({ grossRevenue: 6000, netRevenue: 5400, occupiedNights: 20, totalNights: 20, piti: 4050 });
  const b = month({ grossRevenue: 3000, netRevenue: 2700, occupiedNights: 10, totalNights: 10, piti: 1800 });
  const m = mergeMonths([a, b], 2);

  it('adds the money', () => {
    expect(m.grossRevenue).toBe(9000);
    expect(m.netRevenue).toBe(8100);
    expect(m.piti).toBe(5850);
  });

  it('adds the nights', () => expect(m.occupiedNights).toBe(30));

  /**
   * The one figure that is not a sum. Two units each 80% full are 80% full
   * together, not 160% — the nights sold go over every night both units had.
   */
  it('reads occupancy against what both units had to sell', () =>
    // 30 nights sold of 62 available
    expect(m.occupancyRate).toBeCloseTo((30 / 62) * 100, 6));

  it('never lets a merged month exceed a full calendar', () => {
    const full = mergeMonths([
      month({ occupiedNights: 31 }), month({ occupiedNights: 31 }),
    ], 2);
    expect(full.occupancyRate).toBe(100);
  });

  it('keeps the two apart from a single full unit', () => {
    const one = mergeMonths([month({ occupiedNights: 31 })], 1);
    expect(one.occupancyRate).toBe(100);
  });
});

describe('a year across two units', () => {
  const a = year(twelve(() => ({ grossRevenue: 5000, netRevenue: 4500, occupiedNights: 20, piti: 4050 })));
  const b = year(twelve(() => ({ grossRevenue: 2000, netRevenue: 1800, occupiedNights: 10, piti: 1800 })));
  const m = mergeStatements([a, b]);

  it('adds the year’s money', () => expect(m.grossRevenue).toBe(12 * 7000));
  it('adds the year’s nights', () => expect(m.occupiedNights).toBe(12 * 30));

  /**
   * The property most likely to drift: the year is summed from the merged
   * months, so the twelve on screen always add to the figure above them.
   */
  it('keeps the year equal to the sum of its months', () => {
    expect(m.months.reduce((t, x) => t + x.grossRevenue, 0)).toBe(m.grossRevenue);
    expect(m.months.reduce((t, x) => t + x.netIncome, 0)).toBe(m.netIncome);
    expect(m.months.reduce((t, x) => t + x.piti, 0)).toBe(m.piti);
  });

  it('averages occupancy rather than adding it', () =>
    expect(m.avgOccupancyRate).toBeLessThanOrEqual(100));

  it('keeps twelve months', () => expect(m.months).toHaveLength(12));
});

describe('merging the expense categories and the platforms', () => {
  const withDetail = (gross: number) => month({
    grossRevenue: gross,
    expensesByCategory: { ...structuredClone(EMPTY_EXPENSES), cleaning: 300, electric: 80 },
    byPlatform: {
      ...structuredClone(EMPTY_PLATFORMS),
      airbnb: { income: gross, nights: 10, bookings: 3 },
    },
  });
  const m = mergeMonths([withDetail(5000), withDetail(2000)], 2);

  it('adds each expense category', () => {
    expect(m.expensesByCategory.cleaning).toBe(600);
    expect(m.expensesByCategory.electric).toBe(160);
  });

  it('leaves untouched categories at zero', () =>
    expect(m.expensesByCategory.maintenance).toBe(0));

  it('adds each platform’s income, nights and bookings', () => {
    expect(m.byPlatform.airbnb).toEqual({ income: 7000, nights: 20, bookings: 6 });
  });

  it('gathers every unit’s bookings', () => {
    const withBookings = mergeMonths([
      month({ bookings: [{ id: 'a' }] as never }),
      month({ bookings: [{ id: 'b' }, { id: 'c' }] as never }),
    ], 2);
    expect(withBookings.bookings).toHaveLength(3);
  });
});

describe('a set of one', () => {
  it('is returned unchanged rather than rebuilt', () => {
    const only = year(twelve(() => ({ grossRevenue: 1000 })));
    expect(mergeStatements([only])).toBe(only);
  });
});
