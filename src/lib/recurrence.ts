// When a recurring expense lands.
//
// Recurrence used to mean "every month, forever", which charged an annual
// insurance premium or a quarterly tax bill twelve times a year. An expense now
// carries how often it repeats, and every place that totals a month — the income
// statement, the forecast, the expenses grid — asks this one question rather than
// re-deriving the answer.

import { Expense, RecurrenceFrequency } from '@/types';
import { DateRange, inRange, recurrenceOverlapsRange } from '@/lib/dateRange';

/**
 * Anything that repeats on a schedule: an expense, or a charge on a lease.
 *
 * The questions below are about the recurrence, not about what is recurring,
 * so they take this shape rather than one record type. The expense side proved
 * the rule; the revenue side should not grow a second one.
 */
export type Recurs = Pick<Expense, 'date' | 'recurring' | 'recurrenceFrequency' | 'recurrenceEnd'>;

export const RECURRENCE_FREQUENCIES: {
  id: RecurrenceFrequency;
  /** For the picker, phrased as the cadence. */
  label: string;
  /** For the badge on a saved expense. */
  short: string;
  everyMonths: number;
}[] = [
  { id: 'monthly', label: 'Every month', short: 'Monthly', everyMonths: 1 },
  { id: 'quarterly', label: 'Every 3 months', short: 'Quarterly', everyMonths: 3 },
  { id: 'annual', label: 'Once a year', short: 'Annual', everyMonths: 12 },
];

export const DEFAULT_FREQUENCY: RecurrenceFrequency = 'monthly';

/**
 * How many months apart a recurring expense's occurrences are.
 *
 * Records saved before frequencies existed carry none, and every one of them was
 * monthly, so an absent frequency reads as monthly and their totals do not move.
 */
export function everyMonths(frequency?: RecurrenceFrequency): number {
  return RECURRENCE_FREQUENCIES.find(f => f.id === frequency)?.everyMonths ?? 1;
}

export function frequencyLabel(e: Pick<Expense, 'recurrenceFrequency'>): string {
  const match = RECURRENCE_FREQUENCIES.find(f => f.id === e.recurrenceFrequency);
  return (match ?? RECURRENCE_FREQUENCIES[0]).short;
}

/** Whole months from one YYYY-MM to another; negative if `to` is earlier. */
function monthsBetween(from: string, to: string): number {
  const [fromYear, fromMonth] = from.split('-').map(Number);
  const [toYear, toMonth] = to.split('-').map(Number);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

/**
 * Does this expense land in the given month (YYYY-MM)?
 *
 * A one-off lands in the month it is dated. A recurring one lands on its start
 * month and every `everyMonths` after, up to `recurrenceEnd` if it has one — so
 * a premium first paid in March is charged in March, not in April.
 */
export function occursInMonth(e: Recurs, month: string): boolean {
  if (!e.recurring) return e.date.startsWith(month);

  const start = e.date.slice(0, 7);
  if (month < start) return false;
  const end = e.recurrenceEnd ? e.recurrenceEnd.slice(0, 7) : null;
  if (end && month > end) return false;

  return monthsBetween(start, month) % everyMonths(e.recurrenceFrequency) === 0;
}

/** The subset of `months` (YYYY-MM) this expense lands in. */
export function occurrencesIn(e: Recurs, months: string[]): string[] {
  return months.filter(month => occursInMonth(e, month));
}

/** Every month (YYYY-MM) a bounded range touches, ends included. */
export function monthsOfRange(range: DateRange): string[] {
  const months: string[] = [];
  const [startYear, startMonth] = range.from.slice(0, 7).split('-').map(Number);
  const last = range.to.slice(0, 7);
  for (let y = startYear, m = startMonth; ; m++) {
    if (m > 12) { m = 1; y++; }
    const key = `${y}-${String(m).padStart(2, '0')}`;
    if (key > last) break;
    months.push(key);
  }
  return months;
}

/**
 * Does this expense actually charge inside the range?
 *
 * An open-ended range cannot be enumerated, so it falls back to asking whether
 * the series is live at all — a recurrence with no end always charges eventually.
 */
export function occursInRange(e: Recurs, range: DateRange): boolean {
  if (!e.recurring) return inRange(e.date, range);
  if (!range.from || !range.to) return recurrenceOverlapsRange(e.date, e.recurrenceEnd, range);
  return monthsOfRange(range).some(month => occursInMonth(e, month));
}


// ─── What a window is actually charged ───────────────────────────────────────
//
// A recurring expense is one record and many charges. Everywhere that totals a
// period has to count the charges; counting the records says a cost begun in
// April was incurred once, in April — which is exactly what a five-year
// commitment entered in April looked like on the expenses page.

/** Days in a `YYYY-MM`, built from parts so no timezone can shift it. */
function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** One charge of an expense, dated where it lands. */
export interface Charge {
  /** The record behind it. An edit or a delete acts on this, not on the
   *  charge: a series is one record however many times it is billed. */
  expense: Expense;
  /** `YYYY-MM-DD` the charge falls on. */
  date: string;
  /** True where this is one of several charges from one record. */
  repeat: boolean;
}

/**
 * The day of the month a series bills on, inside a given month.
 *
 * A cost first paid on the 31st is charged on the 30th of a 30-day month and
 * on the 28th of February, rather than skipping those months or sliding into
 * the next one.
 */
function chargeDate(e: Recurs, month: string): string {
  const day = Math.min(Number(e.date.slice(8, 10)) || 1, daysInMonth(month));
  return `${month}-${String(day).padStart(2, '0')}`;
}

/**
 * Every charge these expenses make in these months, one entry per occurrence.
 *
 * Months are `YYYY-MM` and need not be contiguous. The result is sorted by
 * date, so a list of it reads as a ledger.
 */
export function chargesIn(expenses: readonly Expense[], months: readonly string[]): Charge[] {
  const charges: Charge[] = [];
  for (const expense of expenses) {
    const landing = occurrencesIn(expense, [...months]);
    for (const month of landing) {
      charges.push({
        expense,
        date: expense.recurring ? chargeDate(expense, month) : expense.date,
        repeat: Boolean(expense.recurring) && landing.length > 1,
      });
    }
  }
  return charges.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The months a range covers, with an open end closed off.
 *
 * "All" has no bounds, and a series with no end date would charge forever
 * against it. The ledger is what has been spent, so an open end stops at the
 * latest month the records themselves reach, or at today — whichever is
 * later. A window that names its own ends is taken as given, future months
 * included: asking for next year is asking what next year will cost.
 */
export function chargeableMonths(
  range: DateRange, expenses: readonly Expense[], today: string,
): string[] {
  const dates = expenses.map(e => e.date).filter(Boolean);
  const from = range.from || (dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : today);
  const latest = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : today;
  const to = range.to || (latest > today ? latest : today);
  if (from > to) return [];
  return monthsOfRange({ from, to });
}
