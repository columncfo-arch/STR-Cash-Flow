// What a month still to come will finish at, judged from what is already sold.
//
// A plan is a guess made before the year started. A reservation is a guest who
// has paid. Once bookings exist for a month they are the better evidence — but
// not the whole of it, because more will arrive between now and then.
//
// That remainder is built rather than scaled: a month has only so many nights,
// and what is not sold yet is the only thing left to sell. So the estimate is
//
//     what is sold  +  nights still vacant × how many of those usually fill
//                      × what this month's own bookings are going for
//
// Scaling revenue by a ratio instead would let a month project past the money
// it could physically earn — thirty-one nights is thirty-one nights, however
// the arithmetic lands. Taking the rate from the month's own bookings keeps a
// December projection on December's prices rather than on the year's average.

import { occupiedNights, type StayNights } from '@/lib/occupancy';

/** What this needs of a booking: when it stays, when it was made, what it earned. */
export interface PacedBooking extends StayNights {
  /** `YYYY-MM-DD`: when the reservation was made. Without it a stay cannot
   *  contribute to the shape of history, only to today's total. */
  bookingDate?: string;
}

export interface PickupEstimate {
  /** Where the month is expected to finish. */
  projected: number;
  /** Revenue already sold. */
  onBooks: number;
  /** Nights of the month already sold. */
  bookedNights: number;
  /** Nights of the month still to sell. */
  vacantNights: number;
  /** What this month's own bookings are going for, per night. */
  adr: number;
  /** Share of the still-vacant nights expected to fill, from history. */
  fillRate: number;
  /** The allowance itself: vacant × fillRate × adr. */
  allowance: number;
  /** How many closed months the fill rate was averaged over. */
  basis: number;
  /** Days from today to the first of the month; negative once it has begun. */
  daysOut: number;
}

export interface PickupOptions {
  /** Refuse to project from fewer closed months than this. */
  minBasis?: number;
  /** A closed month needs this much of its revenue carrying booking dates to
   *  be worth comparing against; below it the shape would be mostly invented. */
  minDatedShare?: number;
}

const DEFAULTS: Required<PickupOptions> = { minBasis: 3, minDatedShare: 0.8 };

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number {
  // Parsed as UTC at both ends, so the difference is exact and no local
  // timezone can round it to the wrong day.
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Nights in a `YYYY-MM`. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** `YYYY-MM-DD` shifted by whole days, without going through local time. */
function shift(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString().slice(0, 10);
}

const inMonth = (b: PacedBooking, month: string) => b.checkIn.startsWith(`${month}-`);

/** Every month that has bookings, as `YYYY-MM`, in order. */
export function monthsPresent(bookings: readonly PacedBooking[]): string[] {
  return [...new Set(bookings.map(b => b.checkIn.slice(0, 7)).filter(m => m.length === 7))].sort();
}

/** The stays of a month that had been made by `asOf`. */
function soldBy(
  bookings: readonly PacedBooking[], month: string, asOf: string,
): PacedBooking[] {
  return bookings.filter(b => inMonth(b, month) && b.bookingDate && b.bookingDate <= asOf);
}

/**
 * The share of a closed month's then-vacant nights that went on to fill.
 *
 * Measured in nights rather than money, because it is multiplied by a rate
 * afterwards and counting it in revenue would apply that rate twice.
 */
function fillRateFor(
  bookings: readonly PacedBooking[], month: string, daysOut: number, minDatedShare: number,
): number | null {
  const all = bookings.filter(b => inMonth(b, month));
  const finalRevenue = all.reduce((t, b) => t + b.income, 0);
  if (finalRevenue <= 0) return null;

  // A month whose bookings mostly lack booking dates has no usable shape.
  const dated = all.filter(b => b.bookingDate).reduce((t, b) => t + b.income, 0);
  if (dated / finalRevenue < minDatedShare) return null;

  const nights = daysInMonth(month);
  const soldThen = occupiedNights(soldBy(bookings, month, shift(`${month}-01`, -daysOut)), month).size;
  const soldFinal = occupiedNights(all, month).size;

  const vacantThen = nights - soldThen;
  if (vacantThen <= 0) return null; // nothing was left to fill; it says nothing about pickup
  return Math.min(Math.max((soldFinal - soldThen) / vacantThen, 0), 1);
}

/**
 * Where a month still open is expected to finish.
 *
 * Null when the month has nothing sold yet — the rate has to come from its own
 * bookings and there are none — or when too few closed months carry the booking
 * dates needed to say how much of a vacancy usually fills. The caller falls
 * back to the plan, which is what a plan is for.
 *
 * Never projects below what is already sold: cancellations happen, but a
 * forecast that assumes them is not a forecast of this month.
 */
export function projectMonthGross(
  bookings: readonly PacedBooking[],
  month: string,
  asOf: string,
  options: PickupOptions = {},
): PickupEstimate | null {
  const { minBasis, minDatedShare } = { ...DEFAULTS, ...options };
  const daysOut = daysBetween(asOf, `${month}-01`);

  const mine = bookings.filter(b => inMonth(b, month));
  const onBooks = mine.reduce((t, b) => t + b.income, 0);
  const bookedNights = occupiedNights(mine, month).size;

  // The rate is this month's own, so without a booking to read it from there is
  // nothing to price the vacancy at.
  if (bookedNights <= 0 || onBooks <= 0) return null;
  const adr = onBooks / bookedNights;
  const vacantNights = Math.max(daysInMonth(month) - bookedNights, 0);

  // Only months that have finished can say how a vacancy fills, and only ones
  // before the month being projected.
  const rates = monthsPresent(bookings)
    .filter(m => m < asOf.slice(0, 7) && m < month)
    .map(m => fillRateFor(bookings, m, daysOut, minDatedShare))
    .filter((r): r is number => r != null);

  if (rates.length < minBasis) return null;
  const fillRate = rates.reduce((t, r) => t + r, 0) / rates.length;

  const allowance = vacantNights * fillRate * adr;
  return {
    projected: onBooks + allowance,
    onBooks,
    bookedNights,
    vacantNights,
    adr,
    fillRate,
    allowance,
    basis: rates.length,
    daysOut,
  };
}
