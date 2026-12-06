// A month laid out as a calendar.
//
// Occupancy was drawn as bars: one per day in the month view, one per month
// across a longer window. Both answer "how full" with a shape you have to
// decode, when the thing being described is a calendar and everyone who runs a
// property already reads one. A grid of nights says which are sold and which
// are open without any decoding at all, and a gap in the middle of a week is
// visible as a gap rather than as a missing bar.
//
// Dates are `YYYY-MM-DD` and are built and compared through UTC, so no local
// timezone can shift a night onto the wrong square.

import { addDays } from '@/lib/dateRange';

/** What this needs of a booking to place it on a calendar. */
export interface CalendarStay {
  checkIn: string;
  nights: number;
  income: number;
  guestName?: string;
  summary?: string;
  platform?: string;
}

/** One square of the grid. */
export interface CalendarNight {
  /** `YYYY-MM-DD`. */
  date: string;
  /** Day of the month, 1-based. */
  day: number;
  occupied: boolean;
  /** What the night sold for: the stay's gross spread over its nights. */
  rate: number | null;
  guest: string;
  platform?: string;
}

export interface MonthCalendar {
  /** `YYYY-MM`. */
  month: string;
  /** Empty squares before the 1st, so it lands under its weekday. */
  leading: number;
  nights: CalendarNight[];
  /** Nights of the month someone slept in. */
  booked: number;
  /** Share of the month sold, 0–100. */
  occupancyPct: number;
}

/** Nights in a `YYYY-MM`. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Weekday the month opens on, 0 = Sunday. */
export function firstWeekday(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
}

/**
 * A month's nights, with whoever is in them.
 *
 * Reads every booking rather than the month's own, because a stay that checked
 * in last month still occupies the first nights of this one — the case a
 * month-scoped list quietly drops.
 *
 * Zero-income rows are skipped, as everywhere else: they stand in for
 * cancellations, and showing them would fill nights nobody stayed.
 */
export function monthCalendar(
  stays: readonly CalendarStay[], month: string,
): MonthCalendar {
  const total = daysInMonth(month);
  const prefix = `${month}-`;
  const nights: CalendarNight[] = Array.from({ length: total }, (_, i) => ({
    date: `${prefix}${String(i + 1).padStart(2, '0')}`,
    day: i + 1,
    occupied: false,
    rate: null,
    guest: '',
    platform: undefined,
  }));

  for (const stay of stays) {
    if (stay.income <= 0 || !stay.checkIn) continue;
    const span = Math.max(1, stay.nights || 0);
    const rate = stay.income / span;
    const guest = stay.guestName?.trim() || stay.summary?.trim() || '';
    for (let n = 0; n < span; n++) {
      const date = addDays(stay.checkIn, n);
      if (!date.startsWith(prefix)) continue;
      const cell = nights[Number(date.slice(8, 10)) - 1];
      if (!cell) continue;
      cell.occupied = true;
      cell.rate = rate;
      cell.guest = guest;
      cell.platform = stay.platform;
    }
  }

  const booked = nights.filter(n => n.occupied).length;
  return {
    month,
    leading: firstWeekday(month),
    nights,
    booked,
    occupancyPct: total > 0 ? (booked / total) * 100 : 0,
  };
}
