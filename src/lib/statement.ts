// Building a year's income statement for one property.
//
// Lifted out of the income-statement route so the portfolio view can build the
// same statement for every unit without a second, drifting implementation.

import { occupancyPct, occupiedNights } from '@/lib/occupancy';
import { cleaningExpense } from '@/lib/cleaning';
import {
  loadBookings, loadExpenses, loadLeaseCharges, loadLeases, loadSettings, type Scope,
} from '@/lib/storage';
import {
  AnnualStatement, Booking, Expense, ExpenseCategory, Lease, LeaseCharge,
  MonthlyStatement, Platform, PnLSummary,
} from '@/types';
import { leaseTotalsForMonth } from '@/lib/lease';
import type { PitiSplit } from '@/lib/mortgage';
import { occurrencesIn } from '@/lib/recurrence';
import { splitPiti } from '@/lib/mortgage';
import { ownsMonth, pitiMonthsIn } from '@/lib/ownership';
import { getDaysInMonth } from 'date-fns';

const PLATFORMS: Platform[] = ['airbnb', 'booking', 'vrbo', 'direct', 'other'];
const EXPENSE_CATS: ExpenseCategory[] = ['cleaning', 'electric', 'water', 'internet', 'yard_care', 'supplies', 'refund', 'maintenance', 'capex', 'other'];

function emptyPlatformBreakdown() {
  return Object.fromEntries(
    PLATFORMS.map(p => [p, { income: 0, nights: 0, bookings: 0 }])
  ) as Record<Platform, { income: number; nights: number; bookings: number }>;
}

function emptyExpensesByCategory(): Record<ExpenseCategory, number> {
  return Object.fromEntries(EXPENSE_CATS.map(c => [c, 0])) as Record<ExpenseCategory, number>;
}

// Expands expenses into one copy per month they land in (YYYY-MM prefix), so a
// recurring cost is counted once per occurrence rather than once in total.
function expandExpenses(expenses: Expense[], monthPrefixes: string[]): Expense[] {
  return expenses.flatMap(e => occurrencesIn(e, monthPrefixes).map(() => e));
}

function buildPnL(
  bookings: Booking[],
  expenses: Expense[],
  monthlyPITI: number,
  months: number,
  cleaningCostPerBooking: number = 0,
  pitiSplit: PitiSplit = { interest: 0, principal: 0, taxesInsurance: monthlyPITI, derived: false },
  leaseRevenue: number = 0,
): PnLSummary {
  // Rent joins gross revenue and carries no platform fee and no
  // platform-remitted tax — nobody takes a cut of rent — so it flows through to
  // net revenue untouched. A property with no leases adds zero and every figure
  // below is exactly what it was.
  const grossRevenue = bookings.reduce((s, b) => s + b.income, 0) + leaseRevenue;
  const platformFees = bookings.reduce((s, b) => s + (b.platformFee ?? 0), 0);
  const fastPayFees = bookings.reduce((s, b) => s + (b.fastPayFee ?? 0), 0);
  const taxRemitted = bookings.reduce((s, b) => s + (b.taxRemitted ?? 0) + (b.taxWithheld ?? 0), 0);
  const ownerTaxes = bookings.reduce((s, b) => s + (b.lodgingTaxOwnerRemits ?? 0), 0);

  const expensesByCategory = emptyExpensesByCategory();
  for (const e of expenses) {
    expensesByCategory[e.category] = (expensesByCategory[e.category] ?? 0) + e.amount;
  }
  // Cleaning is either what was entered or the per-turnover rate from Settings,
  // never the two added together -- and the rate skips cancellations, nobody
  // having cleaned a room that was not occupied.
  expensesByCategory.cleaning = cleaningExpense(
    expenses.filter(e => e.category === 'cleaning'), cleaningCostPerBooking, bookings,
  );

  const refunds = expensesByCategory.refund;
  // Spent on the asset, not on running it. Left out of operating expenses on
  // purpose, so one roof does not read as a bad year of letting.
  const capitalExpenses = expensesByCategory.capex;
  const netRevenue = grossRevenue - platformFees - fastPayFees - taxRemitted - refunds;

  const totalOperatingExpenses =
    expensesByCategory.cleaning +
    expensesByCategory.electric +
    expensesByCategory.water +
    expensesByCategory.internet +
    expensesByCategory.yard_care +
    expensesByCategory.supplies +
    expensesByCategory.maintenance +
    expensesByCategory.other +
    ownerTaxes;

  const piti = monthlyPITI * months;
  // The costs of carrying the property, separated from the principal repayment,
  // which is equity rather than an expense
  const mortgageInterest = pitiSplit.interest * months;
  const mortgagePrincipal = pitiSplit.principal * months;
  const mortgageTaxesInsurance = pitiSplit.taxesInsurance * months;
  /**
   * Property tax and insurance, which are operating costs wherever they are
   * paid from.
   *
   * They are paid inside the mortgage payment, and this used to put the whole
   * payment below NOI — so NOI was struck before tax and insurance and read
   * 20-30% high on a typical unit, with every cap rate built on it flattered
   * to match.
   *
   * What the loan explains is debt service; the rest of the payment is
   * escrow. A payment the loan cannot explain, for want of a rate or a term,
   * is not divided at all: NOI stays where it was rather than taking the
   * whole mortgage as an operating cost.
   */
  const escrow = (pitiSplit.derived ? pitiSplit.taxesInsurance : 0) * months;
  const operatingIncome = netRevenue - totalOperatingExpenses - escrow;
  /**
   * Profit after the costs of carrying the property, before the principal
   * repayment — which is equity, not a cost.
   *
   * Tax and insurance are inside operating income now, so only what is left
   * of the payment beyond them comes off here. Where the loan cannot be
   * split that remainder is the rest of the payment, and this equals cash
   * flow: with no way to tell principal from interest there is no equity
   * figure to add back.
   */
  const netProfit = operatingIncome - mortgageInterest - (mortgageTaxesInsurance - escrow);
  // Unchanged, and deliberately so: what leaves the bank once the whole
  // payment is made. Moving tax and insurance above NOI nets out here.
  const netIncome = operatingIncome - (piti - escrow);

  return {
    grossRevenue,
    leaseRevenue,
    platformFees,
    fastPayFees,
    taxRemitted,
    refunds,
    netRevenue,
    expensesByCategory,
    ownerTaxes,
    escrow,
    capitalExpenses,
    totalOperatingExpenses,
    operatingIncome,
    piti,
    mortgageInterest,
    mortgagePrincipal,
    mortgageTaxesInsurance,
    netProfit,
    netIncome,
  };
}

function buildMonthly(
  year: number,
  month: number,
  bookings: Booking[],
  expenses: Expense[],
  monthlyPITI: number,
  cleaningCostPerBooking: number = 0,
  pitiSplit?: PitiSplit,
  leases: Lease[] = [],
  leaseCharges: LeaseCharge[] = [],
  ownership: { ownedFrom?: string; ownedUntil?: string } = {},
): MonthlyStatement {
  // Use string prefix to avoid timezone shifts from Date parsing
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  const monthBookings = bookings.filter(b => b.checkIn.startsWith(prefix));
  const daysInMonth = getDaysInMonth(new Date(year, month - 1));
  const monthExpenses = expandExpenses(expenses, [prefix]);

  const byPlatform = emptyPlatformBreakdown();
  let totalNights = 0;

  for (const b of monthBookings) {
    // Skip $0-income bookings (cancellations) from nights/booking stats so they
    // don't drag down ADR, occupancy, and avg-stay calculations.
    if (b.income > 0) {
      totalNights += b.nights;
      byPlatform[b.platform].nights += b.nights;
      byPlatform[b.platform].bookings += 1;
    }
    byPlatform[b.platform].income += b.income;
  }

  const { revenue: leaseRevenue, leasedDays } = leaseTotalsForMonth(leases, leaseCharges, prefix);
  const owned = ownsMonth(ownership, prefix);
  // No mortgage in a month the property was not owned. Without this a unit
  // bought part-way through a year carried payments it never made, which lands
  // squarely on cash flow.
  const pnl = buildPnL(
    monthBookings, monthExpenses, monthlyPITI, owned ? 1 : 0,
    cleaningCostPerBooking, pitiSplit, leaseRevenue,
  );

  // Occupancy is a fact about the calendar, not about revenue, so it counts the
  // nights OF THIS MONTH someone slept in -- not the nights of the stays that
  // checked in during it. A stay running past the end of the month belongs to
  // this month only up to the boundary, and a night two stays both claim is
  // still one night. `totalNights` above keeps the other basis, since this
  // month holds the whole of those stays' income and ADR has to divide by the
  // nights that income was earned over.
  //
  // Counted from every booking rather than this month's, a stay that checked in
  // last month still occupying the first nights of this one.
  const occupied = occupiedNights(bookings, prefix);

  return {
    year,
    month,
    bookings: monthBookings,
    totalNights,
    occupiedNights: occupied.size,
    leasedDays,
    occupancyRate: occupancyPct(occupied.size, leasedDays, daysInMonth),
    byPlatform,
    ...pnl,
  };
}


export async function buildAnnualStatement(scope: Scope, year: number): Promise<{ statement: AnnualStatement; years: number[] }> {

  const [allBookings, allExpenses, allLeases, allLeaseCharges, settings] = await Promise.all([
    loadBookings(scope),
    loadExpenses(scope),
    loadLeases(scope),
    loadLeaseCharges(scope),
    loadSettings(scope),
  ]);

  const cleaningCostPerBooking = settings.cleaningFeePerBooking ?? 0;
  const pitiSplit = splitPiti(settings);
  const months: MonthlyStatement[] = [];
  for (let m = 1; m <= 12; m++) {
    months.push(buildMonthly(
      year, m, allBookings, allExpenses, settings.monthlyPITI, cleaningCostPerBooking, pitiSplit,
      allLeases, allLeaseCharges, settings,
    ));
  }

  const yearBookings = allBookings.filter(b => b.checkIn.startsWith(String(year)));
  const yearMonthPrefixes = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const yearExpenses = expandExpenses(allExpenses, yearMonthPrefixes);

  const byPlatform = emptyPlatformBreakdown();
  let totalNights = 0;
  let occupied = 0;
  let leasedDays = 0;
  // Summed from the months rather than recomputed, so the year can never
  // disagree with the twelve figures it is made of
  let leaseRevenue = 0;

  for (const ms of months) {
    totalNights += ms.totalNights;
    occupied += ms.occupiedNights;
    leasedDays += ms.leasedDays;
    leaseRevenue += ms.leaseRevenue;
    for (const p of PLATFORMS) {
      byPlatform[p].income += ms.byPlatform[p].income;
      byPlatform[p].nights += ms.byPlatform[p].nights;
      byPlatform[p].bookings += ms.byPlatform[p].bookings;
    }
  }

  const now = new Date();
  // Months of the year that have happened, narrowed to the ones the property
  // was actually owned for.
  const elapsed = year < now.getFullYear() ? 12 : Math.min(now.getMonth() + 1, 12);
  const pitiMonths = pitiMonthsIn(settings, year, elapsed);
  const annualPnL = buildPnL(
    yearBookings, yearExpenses, settings.monthlyPITI, pitiMonths, cleaningCostPerBooking, pitiSplit,
    leaseRevenue,
  );

  const statement: AnnualStatement = {
    year,
    months,
    totalNights,
    occupiedNights: occupied,
    leasedDays,
    avgOccupancyRate: months.slice(0, pitiMonths).reduce((s, m) => s + m.occupancyRate, 0) / pitiMonths,
    byPlatform,
    ...annualPnL,
  };

  // Sliced, not parsed: `new Date('2026-01-01')` is UTC midnight, which reads as
  // the previous year anywhere west of it, filing a New Year check-in under the
  // wrong year in the year picker.
  const years = [...new Set(allBookings.map(b => Number(b.checkIn.slice(0, 4))))]
    .filter(y => y > 0)
    .sort();
  return { statement, years };
}
