// Several units' books read as one.
//
// Every figure in a statement is a sum except the rates, so merging is mostly
// addition. The exception is occupancy, which is a share and cannot be added:
// two units each 80% full are 80% full together, not 160%. It is recomputed
// against the nights the whole set had to sell.
//
// Nothing here invents a figure. A field absent from one unit contributes
// nothing rather than a guess, which keeps a portfolio total equal to the sum
// of the units it was built from.

import type { AnnualStatement, ExpenseCategory, MonthlyStatement, Platform } from '@/types';
import { occupancyPct } from '@/lib/occupancy';
import { daysInMonth } from '@/lib/calendar';

/** The money fields, every one of which adds. */
const SUMMED = [
  'grossRevenue', 'leaseRevenue', 'platformFees', 'fastPayFees', 'taxRemitted',
  'refunds', 'netRevenue', 'ownerTaxes', 'escrow', 'capitalExpenses', 'totalOperatingExpenses', 'operatingIncome',
  'piti', 'mortgageInterest', 'mortgagePrincipal', 'mortgageTaxesInsurance',
  'netProfit', 'netIncome',
] as const;

type Summed = typeof SUMMED[number];

const addInto = <K extends string>(into: Record<K, number>, from: Record<K, number>) => {
  for (const k of Object.keys(from) as K[]) into[k] = (into[k] ?? 0) + from[k];
};

/**
 * One month across several units.
 *
 * `unitCount` is how many units the month had to sell, which is what turns a
 * pile of nights back into a percentage.
 */
export function mergeMonths(
  months: readonly MonthlyStatement[], unitCount: number,
): MonthlyStatement {
  const first = months[0];
  const merged = {
    ...first,
    bookings: months.flatMap(m => m.bookings),
    totalNights: 0,
    occupiedNights: 0,
    leasedDays: 0,
    expensesByCategory: {} as Record<ExpenseCategory, number>,
    byPlatform: {} as MonthlyStatement['byPlatform'],
  } as MonthlyStatement;

  for (const key of SUMMED) {
    (merged as Record<Summed, number>)[key] = months.reduce((t, m) => t + m[key], 0);
  }

  for (const m of months) {
    merged.totalNights += m.totalNights;
    merged.occupiedNights += m.occupiedNights;
    merged.leasedDays += m.leasedDays;
    addInto(merged.expensesByCategory, m.expensesByCategory);
    for (const p of Object.keys(m.byPlatform) as Platform[]) {
      const into = merged.byPlatform[p] ?? { income: 0, nights: 0, bookings: 0 };
      merged.byPlatform[p] = {
        income: into.income + m.byPlatform[p].income,
        nights: into.nights + m.byPlatform[p].nights,
        bookings: into.bookings + m.byPlatform[p].bookings,
      };
    }
  }

  // A share, not a sum. Two units each 80% full are 80% full together, so the
  // nights sold are measured against every night every unit had to sell.
  const sellable = daysInMonth(`${first.year}-${String(first.month).padStart(2, '0')}`)
    * Math.max(1, unitCount);
  merged.occupancyRate = occupancyPct(merged.occupiedNights, merged.leasedDays, sellable);

  return merged;
}

/**
 * Several units' years as one.
 *
 * The year is summed from the merged months rather than from each unit's own
 * annual figures, so the twelve months on screen always add up to the year
 * above them — the property that would otherwise be the first to drift.
 */
export function mergeStatements(statements: readonly AnnualStatement[]): AnnualStatement {
  if (statements.length === 1) return statements[0];
  const first = statements[0];
  const unitCount = statements.length;

  const months: MonthlyStatement[] = Array.from({ length: 12 }, (_, i) =>
    mergeMonths(statements.map(s => s.months[i]).filter(Boolean), unitCount));

  const merged = {
    ...first,
    months,
    expensesByCategory: {} as Record<ExpenseCategory, number>,
    byPlatform: {} as AnnualStatement['byPlatform'],
  } as AnnualStatement;

  for (const key of SUMMED) {
    (merged as Record<Summed, number>)[key] = months.reduce((t, m) => t + m[key], 0);
  }
  merged.totalNights = months.reduce((t, m) => t + m.totalNights, 0);
  merged.occupiedNights = months.reduce((t, m) => t + m.occupiedNights, 0);
  merged.leasedDays = months.reduce((t, m) => t + m.leasedDays, 0);

  for (const m of months) {
    addInto(merged.expensesByCategory, m.expensesByCategory);
    for (const p of Object.keys(m.byPlatform) as Platform[]) {
      const into = merged.byPlatform[p] ?? { income: 0, nights: 0, bookings: 0 };
      merged.byPlatform[p] = {
        income: into.income + m.byPlatform[p].income,
        nights: into.nights + m.byPlatform[p].nights,
        bookings: into.bookings + m.byPlatform[p].bookings,
      };
    }
  }

  // Averaged over the same months the units' own averages covered, so a
  // portfolio reads on the same span as the units in it.
  const counted = first.months.length > 0
    ? statements[0].months.filter((_, i) => months[i]).length
    : 0;
  merged.avgOccupancyRate = counted > 0
    ? months.reduce((t, m) => t + m.occupancyRate, 0) / counted
    : 0;

  return merged;
}
