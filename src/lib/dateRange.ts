// Shared date-range filtering for the bookings and expenses lists.
//
// Records store plain YYYY-MM-DD with no time component. Parsing those through
// `new Date()` reads them as UTC midnight, which shifts a day backwards in
// western timezones — so bounds are built from local date parts and compared
// as strings throughout.

const pad = (n: number) => String(n).padStart(2, '0');

export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Shift a YYYY-MM-DD string by whole days.
 *
 * Built from local date parts so it never drifts a day the way
 * `new Date('2026-08-01')` (parsed as UTC midnight) does. Day overflow is
 * handled by Date itself, so Aug 30 + 3 lands on Sep 2.
 */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return isoDate(new Date(y, m - 1, d + days));
}

export type RangePreset = 'month' | 'ytd' | 'last12' | 'all' | 'custom';

export interface DateRange {
  from: string; // '' = unbounded
  to: string;   // '' = unbounded
}

export const RANGE_PRESETS: { id: Exclude<RangePreset, 'custom'>; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'ytd', label: 'YTD' },
  { id: 'last12', label: 'Last 12 Months' },
  { id: 'all', label: 'All' },
];

export function presetRange(preset: Exclude<RangePreset, 'custom'>, now = new Date()): DateRange {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case 'month':
      // day 0 of next month = last day of this one
      return { from: isoDate(new Date(y, m, 1)), to: isoDate(new Date(y, m + 1, 0)) };
    case 'ytd':
      return { from: isoDate(new Date(y, 0, 1)), to: isoDate(now) };
    case 'last12':
      return { from: isoDate(new Date(y - 1, m, now.getDate())), to: isoDate(now) };
    case 'all':
      return { from: '', to: '' };
  }
}

/** A single dated record falls inside the range. */
export function inRange(date: string | undefined, range: DateRange): boolean {
  if (!date) return false;
  if (range.from && date < range.from) return false;
  if (range.to && date > range.to) return false;
  return true;
}

/**
 * A recurring record overlaps the range.
 *
 * A monthly expense starting in January with no end date still applies in
 * September, so testing its start date alone would wrongly hide it. This is
 * interval overlap instead: it began on or before the range ends, and had not
 * already finished when the range began.
 */
export function recurrenceOverlapsRange(
  start: string | undefined,
  end: string | null | undefined,
  range: DateRange,
): boolean {
  if (!start) return false;
  if (range.to && start > range.to) return false;
  if (range.from && end && end < range.from) return false;
  return true;
}

// ─── Stepping through months ─────────────────────────────────────────────────
//
// The month presets only ever meant *this* month, so reading last month meant
// typing two dates. These turn a month into a range and back, so a pair of
// arrows can walk it.

/** The `YYYY-MM` a single-month range covers, or '' if it spans something else. */
export function monthOf(range: DateRange): string {
  if (!range.from || !range.to) return '';
  if (range.from.slice(0, 7) !== range.to.slice(0, 7)) return '';
  const [y, m] = range.from.split('-').map(Number);
  const first = isoDate(new Date(y, m - 1, 1));
  const last = isoDate(new Date(y, m, 0));
  return range.from === first && range.to === last ? range.from.slice(0, 7) : '';
}

/** A whole `YYYY-MM` as a range, first day to last. */
export function monthRange(month: string): DateRange {
  const [y, m] = month.split('-').map(Number);
  return { from: isoDate(new Date(y, m - 1, 1)), to: isoDate(new Date(y, m, 0)) };
}

/** A `YYYY-MM` shifted by whole months, rolling over the year end. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** `2026-11` → `November 2026`. */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`;
}

/** The `YYYY-MM` containing today. */
export const thisMonth = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
