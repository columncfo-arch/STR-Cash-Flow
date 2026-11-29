// How much of a month the property was actually occupied.
//
// Two different questions get asked of a month's nights, and one number cannot
// answer both:
//
//  - "what did a night sell for" pairs nights with revenue, and has to count
//    every night of every stay the revenue was booked against — including the
//    nights of a stay that runs past the end of the month, because the whole of
//    its income sits in the month it checked in.
//  - "how full was the property" is a fact about the calendar. It counts the
//    nights of this month that someone slept in, and nothing else: a stay
//    running into next month contributes only the part before the boundary, and
//    a night two stays both claim is still one night.
//
// Using the first number for the second overstates a month with a stay running
// out of it, understates the month it runs into, and counts a double-booked
// night twice. The cap that used to hide the last of those also hid the first
// two, since a month reading exactly 100% looks deliberate.
//
// Dates are `YYYY-MM-DD` throughout and never parsed, so no timezone can move a
// night across a month boundary.

import { addDays } from '@/lib/dateRange';

/** What this needs of a stay to place it on a calendar. */
export interface StayNights {
  checkIn: string;
  nights: number;
  /** Used only to skip the zero-income rows that stand in for cancellations. */
  income: number;
}

/**
 * The distinct nights of `monthPrefix` that these stays occupy.
 *
 * A set rather than a count, so a caller can union it with another source of
 * occupied nights without double-counting the overlap. `monthPrefix` is
 * `YYYY-MM`.
 *
 * Zero-income rows are skipped, matching how the rest of the statement treats
 * them: they stand in for cancellations and would otherwise report nights
 * nobody stayed.
 */
export function occupiedNights(
  stays: readonly StayNights[], monthPrefix: string,
): Set<string> {
  const prefix = `${monthPrefix}-`;
  const nights = new Set<string>();
  for (const stay of stays) {
    if (stay.income <= 0 || !stay.checkIn) continue;
    const span = Math.max(1, stay.nights || 0);
    for (let n = 0; n < span; n++) {
      const night = addDays(stay.checkIn, n);
      if (night.startsWith(prefix)) nights.add(night);
    }
  }
  return nights;
}

/**
 * How full the month was, as a percentage.
 *
 * Leased days are added as a count because a lease covers a continuous run that
 * the lease code has already measured against this month. On a unit let both
 * nightly and on a lease the two could in principle cover the same night, so the
 * total is still held to 100 — but with occupied nights counted distinctly, that
 * ceiling no longer has any ordinary reason to bind, and a month sitting on it
 * is worth looking at rather than worth hiding.
 */
export function occupancyPct(
  occupied: number, leasedDays: number, daysInMonth: number,
): number {
  if (daysInMonth <= 0) return 0;
  return Math.min(((occupied + leasedDays) / daysInMonth) * 100, 100);
}

/**
 * Nights of this month that more than one stay claims.
 *
 * One unit cannot sell a night twice, so any night in here is an error —
 * either a cancellation nothing removed, or two channels that sold the same
 * dates. Counted separately from occupancy because occupancy deliberately
 * ignores the duplication, and something has to not ignore it.
 */
export function doubleBookedNights(
  stays: readonly StayNights[], monthPrefix: string,
): Set<string> {
  const prefix = `${monthPrefix}-`;
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const stay of stays) {
    if (stay.income <= 0 || !stay.checkIn) continue;
    const span = Math.max(1, stay.nights || 0);
    for (let n = 0; n < span; n++) {
      const night = addDays(stay.checkIn, n);
      if (!night.startsWith(prefix)) continue;
      if (seen.has(night)) twice.add(night);
      seen.add(night);
    }
  }
  return twice;
}
