'use client';
import { monthCalendar, type CalendarStay } from '@/lib/calendar';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

const label = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
};

/**
 * A month of nights, sold and open.
 *
 * Occupancy was a bar chart — one bar per day in the month view, one per month
 * over a longer window — which asks the reader to decode a shape to learn
 * something a calendar states outright. A run of open nights in the middle of
 * a week looks like a gap here; on a bar chart it looked like shorter bars.
 *
 * The squares carry the rate where there is room for it, which is the other
 * half of the question: a full month at a poor rate and a half-empty one at a
 * good rate are the two cases the old chart's second axis existed to separate.
 */
export default function OccupancyCalendar({
  month, stays, today, compact = false, fmt,
}: {
  /** `YYYY-MM`. */
  month: string;
  stays: readonly CalendarStay[];
  /** `YYYY-MM-DD`; the square for this date is ringed. */
  today?: string;
  /** Drop the rate from the squares, for a grid of several months. */
  compact?: boolean;
  fmt: (n: number) => string;
}) {
  const cal = monthCalendar(stays, month);

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <p className="text-[11px] font-semibold text-slate-600 truncate">{label(month)}</p>
        <p className="text-[11px] text-slate-400 shrink-0 tabular-nums">
          {cal.booked}/{cal.nights.length} · {Math.round(cal.occupancyPct)}%
        </p>
      </div>

      <div className="grid grid-cols-7 gap-px" role="grid" aria-label={`${label(month)} occupancy`}>
        {WEEKDAYS.map((d, i) => (
          <div key={i} className="text-[9px] text-slate-300 text-center font-medium pb-0.5" aria-hidden>
            {d}
          </div>
        ))}

        {Array.from({ length: cal.leading }, (_, i) => <div key={`pad${i}`} aria-hidden />)}

        {cal.nights.map(n => {
          const isToday = today === n.date;
          const title = n.occupied
            ? `${n.date}${n.guest ? ` · ${n.guest}` : ''}${n.rate != null ? ` · ${fmt(n.rate)}` : ''}`
            : `${n.date} · open`;
          return (
            <div
              key={n.date}
              role="gridcell"
              title={title}
              aria-label={title}
              className={`relative rounded ${compact ? 'aspect-square' : 'min-h-[2.75rem]'}
                flex flex-col items-center justify-center leading-none
                ${n.occupied ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-50 text-slate-300'}
                ${isToday ? 'ring-2 ring-inset ring-slate-900/50' : ''}`}
            >
              <span className={`${compact ? 'text-[9px]' : 'text-[11px]'} font-medium tabular-nums`}>
                {n.day}
              </span>
              {!compact && n.occupied && n.rate != null && (
                <span className="text-[9px] text-emerald-700/70 tabular-nums mt-0.5">
                  {fmt(n.rate)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
