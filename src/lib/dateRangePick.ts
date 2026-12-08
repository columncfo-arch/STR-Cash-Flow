/**
 * Picking a stay out of a calendar.
 *
 * Two date fields make you hold the calendar in your head: open one picker,
 * find the 4th, close it, open another, find the 7th, and hope you did not
 * pick a check-out before the check-in. One calendar with both ends on it
 * answers the question the fields were asking — which nights — in two clicks,
 * and the nights between them are visible rather than arithmetic.
 *
 * Dates are `YYYY-MM-DD` strings throughout and compared as strings, which is
 * both correct for that format and immune to the timezone shifts that `Date`
 * introduces on a date with no time.
 */

export interface DateRange {
  /** Check-in, `YYYY-MM-DD`, or '' while nothing is picked. */
  from: string;
  /** Check-out, `YYYY-MM-DD`, or '' while only the check-in is picked. */
  to: string;
}

export const EMPTY_RANGE: DateRange = { from: '', to: '' };

/**
 * What one click on a day does.
 *
 * Nothing picked yet, or a whole stay already picked: the click starts a new
 * one. A check-in picked and nothing else: a later day closes the stay, and a
 * day on or before the check-in replaces it — clicking backwards means the
 * first click was in the wrong place, and a stay of zero nights is not a thing
 * to let someone save.
 */
export function pickDate(range: DateRange, clicked: string): DateRange {
  if (!range.from || range.to) return { from: clicked, to: '' };
  if (clicked <= range.from) return { from: clicked, to: '' };
  return { from: range.from, to: clicked };
}

/** Nights between the two ends — check-out is the morning you leave. */
export function nightsIn(range: DateRange): number {
  if (!range.from || !range.to) return 0;
  const ms = Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

/**
 * How a day sits in the range being drawn.
 *
 * `hovered` lets a half-made selection preview the stay under the cursor, so
 * the nights light up before the second click rather than after it.
 */
export function dayRole(
  date: string, range: DateRange, hovered?: string,
): 'start' | 'end' | 'between' | null {
  if (!range.from) return null;
  const end = range.to || (hovered && hovered > range.from ? hovered : '');
  if (date === range.from) return 'start';
  if (end && date === end) return 'end';
  if (end && date > range.from && date < end) return 'between';
  return null;
}

/** `YYYY-MM` moved by whole months, which `Date` cannot do without drifting. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** The `YYYY-MM` a date falls in. */
export const monthOf = (date: string): string => date.slice(0, 7);
