// What a month still to come will finish at, judged from what is already sold.
//
// A plan is a guess made before the year started. A reservation is a guest who
// has paid. Once bookings exist for a month, they are the better evidence — but
// they are not the whole answer either, because more will arrive between now
// and then. The gap between the two is pickup, and it is measurable: every
// month that has already closed records how much of its final revenue was on
// the books at any given distance from it.
//
// So the projection asks one question of history — "at this same lead time,
// what share of a month's final revenue did we usually have?" — and divides
// what is on the books now by that share.
//
// Where history cannot answer, this returns null rather than a number. A month
// six months out may have nothing booked and no comparable history, and
// dividing a small figure by a small ratio turns noise into a confident
// forecast. The caller falls back to the plan, which is what a plan is for.

/** What this needs of a booking to place it in time twice over. */
export interface PacedBooking {
  /** `YYYY-MM-DD`: the night the stay begins, which decides its month. */
  checkIn: string;
  /** `YYYY-MM-DD`: when the reservation was made. Without it a stay cannot
   *  contribute to the shape of history, only to today's total. */
  bookingDate?: string;
  income: number;
}

export interface PickupEstimate {
  /** Where the month is expected to finish. */
  projected: number;
  /** What is sold already. */
  onBooks: number;
  /** Share of a month's final revenue usually sold by this lead time. */
  ratio: number;
  /** How many closed months that share was averaged over. */
  basis: number;
  /** Days from today to the first of the month; negative once it has begun. */
  daysOut: number;
}

export interface PickupOptions {
  /**
   * Refuse to project from a share below this. At a long lead time barely
   * anything is sold, so the divisor is tiny and every dollar on the books
   * scales into hundreds — a rounding error presented as a forecast.
   */
  minRatio?: number;
  /** Refuse to project from fewer closed months than this. */
  minBasis?: number;
  /** A closed month needs this much of its revenue carrying booking dates to
   *  be worth comparing against; below it the shape would be mostly invented. */
  minDatedShare?: number;
}

const DEFAULTS: Required<PickupOptions> = { minRatio: 0.15, minBasis: 3, minDatedShare: 0.8 };

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number {
  // Parsed as UTC at both ends, so the difference is exact and no local
  // timezone can round it to the wrong day.
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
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

/** What a month finished at, or stands at now. */
export function finalFor(bookings: readonly PacedBooking[], month: string): number {
  return bookings.filter(b => inMonth(b, month)).reduce((t, b) => t + b.income, 0);
}

/**
 * What was sold for `month` as at `asOf`.
 *
 * A stay with no booking date cannot be placed in time, so it counts only when
 * asked about the present — it is certainly on the books now, but there is no
 * saying whether it was six weeks ago.
 */
export function onBooksAt(
  bookings: readonly PacedBooking[], month: string, asOf: string, today = asOf,
): number {
  return bookings
    .filter(b => inMonth(b, month))
    .filter(b => (b.bookingDate ? b.bookingDate <= asOf : asOf >= today))
    .reduce((t, b) => t + b.income, 0);
}

/** The share of a closed month's revenue that was sold `daysOut` before it began. */
function shareAt(
  bookings: readonly PacedBooking[], month: string, daysOut: number, minDatedShare: number,
): number | null {
  const final = finalFor(bookings, month);
  if (final <= 0) return null;

  // A month whose bookings mostly lack booking dates has no usable shape.
  const dated = bookings
    .filter(b => inMonth(b, month) && b.bookingDate)
    .reduce((t, b) => t + b.income, 0);
  if (dated / final < minDatedShare) return null;

  const asOf = shift(`${month}-01`, -daysOut);
  const sold = bookings
    .filter(b => inMonth(b, month) && b.bookingDate && b.bookingDate <= asOf)
    .reduce((t, b) => t + b.income, 0);
  return sold / final;
}

/**
 * Where a month still open is expected to finish.
 *
 * Null when history cannot support an answer — too few closed months to compare
 * against, or a lead time at which so little is normally sold that the division
 * would amplify noise rather than measure anything.
 *
 * Never projects below what is already sold: bookings can be cancelled, but a
 * forecast that quietly assumes they will be is not a forecast of this month.
 */
export function projectMonthGross(
  bookings: readonly PacedBooking[],
  month: string,
  asOf: string,
  options: PickupOptions = {},
): PickupEstimate | null {
  const { minRatio, minBasis, minDatedShare } = { ...DEFAULTS, ...options };
  const daysOut = daysBetween(asOf, `${month}-01`);
  const onBooks = finalFor(bookings, month);

  // Only months that have finished can say how a month fills, and a month is
  // only comparable from before the one being projected.
  const references = monthsPresent(bookings)
    .filter(m => m < asOf.slice(0, 7) && m < month)
    .map(m => shareAt(bookings, m, daysOut, minDatedShare))
    .filter((r): r is number => r != null);

  if (references.length < minBasis) return null;
  const ratio = references.reduce((t, r) => t + r, 0) / references.length;
  if (ratio < minRatio) return null;

  return {
    projected: Math.max(onBooks / ratio, onBooks),
    onBooks,
    ratio,
    basis: references.length,
    daysOut,
  };
}
