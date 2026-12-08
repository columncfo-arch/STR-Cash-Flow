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
  /** The booking's own id, so a square can lead back to the reservation.
   *  A lease has none: it is not on the bookings page. */
  id?: string;
  checkIn: string;
  nights: number;
  income: number;
  guestName?: string;
  summary?: string;
  platform?: string;
}

/**
 * The reservation behind a square.
 *
 * Carried on the night rather than looked up again, so the hover card and the
 * link out have the whole stay — both its ends, not just the night under the
 * cursor.
 */
export interface StayRef {
  id?: string;
  guest: string;
  platform?: string;
  /** First night. */
  checkIn: string;
  /** The morning they leave — the day after the last night. */
  checkOut: string;
  nights: number;
  /** The whole stay. */
  income: number;
  /** Income spread over the nights. */
  rate: number;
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
  /** The reservation holding this night, where one does. */
  stay?: StayRef;
  /** A stay's first night is tonight — they arrive today. */
  arrival?: StayRef;
  /**
   * A stay's last night was yesterday — they leave this morning.
   *
   * The checkout day is not a night sold, so the square is not occupied by
   * that stay. It still belongs to it until the keys are back, and on a
   * same-day turnover it carries both this and an `arrival`.
   */
  departure?: StayRef;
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

  const cellFor = (date: string): CalendarNight | undefined =>
    date.startsWith(prefix) ? nights[Number(date.slice(8, 10)) - 1] : undefined;

  for (const stay of stays) {
    if (stay.income <= 0 || !stay.checkIn) continue;
    const span = Math.max(1, stay.nights || 0);
    const rate = stay.income / span;
    const guest = stay.guestName?.trim() || stay.summary?.trim() || '';
    const ref: StayRef = {
      id: stay.id,
      guest,
      platform: stay.platform,
      checkIn: stay.checkIn,
      checkOut: addDays(stay.checkIn, span),
      nights: span,
      income: stay.income,
      rate,
    };

    for (let n = 0; n < span; n++) {
      const cell = cellFor(addDays(stay.checkIn, n));
      if (!cell) continue;
      cell.occupied = true;
      cell.rate = rate;
      cell.guest = guest;
      cell.platform = stay.platform;
      cell.stay = ref;
      if (n === 0) cell.arrival = ref;
    }

    // The morning after the last night, which may be in the next month — and
    // may be the day another stay arrives
    const out = cellFor(ref.checkOut);
    if (out) out.departure = ref;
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

// ─── What the empty nights were worth ────────────────────────────────────────
//
// A month reading 65% says a third of it went unsold without saying what that
// cost. Pricing the empty nights at what the sold ones went for turns the
// percentage into money, which is the form the question is actually asked in.
//
// Two figures, not one. A vacant night already past is revenue that will never
// arrive; a vacant night still ahead is inventory. Adding them together would
// report next month's unsold nights as a loss, which is just a month that has
// not finished selling yet.

export interface VacancyValue {
  /** Empty nights already gone. */
  lostNights: number;
  /** Empty nights still to come, today's included. */
  openNights: number;
  /**
   * What a sold night went for this month, averaged.
   *
   * The month's own rate rather than the year's: a December vacancy is worth
   * December's prices. Null where nothing sold and there is no rate to reason
   * from — then the nights are counted and left unpriced rather than valued at
   * a figure from somewhere else.
   */
  adr: number | null;
  /** Revenue the empty past nights would have brought at that rate. */
  lost: number | null;
  /** Revenue the empty nights ahead would bring at it. */
  open: number | null;
}

/**
 * What a month's empty nights were worth, at the rate its sold nights fetched.
 *
 * An upper bound rather than a forecast of recoverable money: filling a
 * calendar usually means discounting to do it, so the last night sold is
 * rarely worth as much as the first. It answers "what was this vacancy worth
 * at today's prices", which is the question that makes a 65% month concrete.
 *
 * `fallbackAdr` prices a month that sold nothing — the window's own rate,
 * where the caller has one. Without it such a month reports nights and no
 * money.
 */
export function vacancyValue(
  cal: MonthCalendar, today: string, fallbackAdr: number | null = null,
): VacancyValue {
  const sold = cal.nights.filter(n => n.occupied && n.rate != null);
  const adr = sold.length > 0
    ? sold.reduce((t, n) => t + (n.rate ?? 0), 0) / sold.length
    : fallbackAdr;

  const vacant = cal.nights.filter(n => !n.occupied);
  const lostNights = vacant.filter(n => n.date < today).length;
  const openNights = vacant.length - lostNights;

  return {
    lostNights,
    openNights,
    adr: adr ?? null,
    lost: adr == null ? null : lostNights * adr,
    open: adr == null ? null : openNights * adr,
  };
}

/** The same, added up over several months. */
export function vacancyAcross(
  cals: readonly MonthCalendar[], today: string,
): VacancyValue {
  // One rate for the months that sold nothing, taken from the ones that did,
  // so an empty month is priced at what the window as a whole fetched.
  const allSold = cals.flatMap(c => c.nights.filter(n => n.occupied && n.rate != null));
  const windowAdr = allSold.length > 0
    ? allSold.reduce((t, n) => t + (n.rate ?? 0), 0) / allSold.length
    : null;

  const parts = cals.map(c => vacancyValue(c, today, windowAdr));
  const some = (pick: (v: VacancyValue) => number | null) =>
    parts.some(p => pick(p) != null)
      ? parts.reduce((t, p) => t + (pick(p) ?? 0), 0)
      : null;

  return {
    lostNights: parts.reduce((t, p) => t + p.lostNights, 0),
    openNights: parts.reduce((t, p) => t + p.openNights, 0),
    adr: windowAdr,
    lost: some(p => p.lost),
    open: some(p => p.open),
  };
}
