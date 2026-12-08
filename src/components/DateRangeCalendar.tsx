'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { daysInMonth, firstWeekday } from '@/lib/calendar';
import {
  dayRole, monthOf, nightsIn, pickDate, shiftMonth, type DateRange,
} from '@/lib/dateRangePick';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const label = (month: string) =>
  `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

/**
 * One calendar, both ends of the stay.
 *
 * Click the check-in, click the check-out. The nights between them fill in as
 * the cursor moves, so the length of the stay is visible before it is
 * committed rather than being the difference between two numbers in two
 * separate fields.
 */
export default function DateRangeCalendar({
  value, onChange, months = 2,
}: {
  value: DateRange;
  onChange: (range: DateRange) => void;
  /** How many months to show side by side. Two makes a stay that crosses a
   *  month end a matter of one click and then another, with no paging. */
  months?: number;
}) {
  const [view, setView] = useState(() => monthOf(value.from || new Date().toISOString().slice(0, 10)));
  const [hovered, setHovered] = useState<string | undefined>(undefined);

  const nights = nightsIn(value);
  const shown = Array.from({ length: months }, (_, i) => shiftMonth(view, i));

  return (
    <div className="border border-slate-200 rounded-xl bg-white">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100">
        <button
          type="button" onClick={() => setView(shiftMonth(view, -1))}
          aria-label="Previous month"
          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-50"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        {/* The months name themselves over their own grids, below — one
            combined label up here would say nothing about which grid is
            which once they stack on a phone. */}
        <span className="text-[11px] uppercase tracking-wide text-slate-400 font-semibold">
          Pick the nights
        </span>
        <button
          type="button" onClick={() => setView(shiftMonth(view, 1))}
          aria-label="Next month"
          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-50"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div
        className="grid gap-x-6 gap-y-3 p-3 sm:grid-cols-2"
        onMouseLeave={() => setHovered(undefined)}
      >
        {shown.map(month => (
          <div key={month}>
            <p className="text-[11px] text-slate-500 font-semibold mb-1.5 text-center">
              {label(month)}
            </p>
            <div className="grid grid-cols-7 gap-y-0.5">
              {WEEKDAYS.map((d, i) => (
                <span key={i} className="text-[10px] text-slate-300 text-center py-1">{d}</span>
              ))}
              {Array.from({ length: firstWeekday(month) }, (_, i) => <span key={`pad-${i}`} />)}
              {Array.from({ length: daysInMonth(month) }, (_, i) => {
                const day = i + 1;
                const date = `${month}-${String(day).padStart(2, '0')}`;
                const role = dayRole(date, value, hovered);
                // The ends are solid; the nights between them are a band, and
                // the band squares off against its ends so the stay reads as
                // one block rather than as separate days
                const tone =
                  role === 'start' || role === 'end'
                    ? 'bg-emerald-600 text-white font-semibold'
                    : role === 'between'
                      ? 'bg-emerald-50 text-emerald-900'
                      : 'text-slate-600 hover:bg-slate-100';
                const shape =
                  role === 'start' ? 'rounded-l-lg rounded-r-none'
                    : role === 'end' ? 'rounded-r-lg rounded-l-none'
                    : role === 'between' ? 'rounded-none'
                    : 'rounded-lg';
                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => onChange(pickDate(value, date))}
                    onMouseEnter={() => setHovered(date)}
                    aria-label={date}
                    aria-pressed={role === 'start' || role === 'end'}
                    className={`h-8 text-xs transition-colors ${tone} ${shape}`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-3 px-3 py-2 border-t border-slate-100">
        <span className="text-xs text-slate-500">
          {!value.from
            ? 'Pick the check-in'
            : !value.to
              ? `Check-in ${value.from} · pick the check-out`
              : `${value.from} → ${value.to} · ${nights} night${nights === 1 ? '' : 's'}`}
        </span>
        {value.from && (
          <button
            type="button"
            onClick={() => onChange({ from: '', to: '' })}
            className="ml-auto text-xs text-slate-400 hover:text-slate-700"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
