'use client';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { monthLabel, shiftMonth, thisMonth } from '@/lib/dateRange';

/**
 * A month, and two arrows to walk it.
 *
 * Reading last month used to mean typing two dates into a custom range, which
 * is a lot of work for the most ordinary question an owner asks. The month
 * presets only ever meant *this* month; this is what makes them mean a month.
 *
 * The forward arrow stops at the current month by default. Every figure these
 * pages show is something that has happened — bookings taken, money spent — so
 * walking into an empty future reads as a bug rather than a feature. The
 * dashboard passes a later bound, having confirmed bookings to show there.
 */
export default function MonthStepper({
  value, onChange, max = thisMonth(), min,
}: {
  /** `YYYY-MM`. */
  value: string;
  onChange: (month: string) => void;
  /** Latest month reachable, inclusive. Defaults to the current one. */
  max?: string;
  /** Earliest month reachable, inclusive. Unbounded by default. */
  min?: string;
}) {
  const prev = shiftMonth(value, -1);
  const next = shiftMonth(value, 1);
  const canPrev = !min || prev >= min;
  const canNext = !max || next <= max;

  const arrow = 'p-1.5 rounded-md text-slate-500 enabled:hover:bg-slate-100 '
    + 'enabled:hover:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed transition-colors';

  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        onClick={() => onChange(prev)}
        disabled={!canPrev}
        className={arrow}
        aria-label={`Go to ${monthLabel(prev)}`}
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      {/* Fixed width so the arrows do not shuffle as the name changes length */}
      <span className="text-sm font-medium text-slate-900 text-center min-w-[7.5rem] tabular-nums">
        {monthLabel(value)}
      </span>
      <button
        type="button"
        onClick={() => onChange(next)}
        disabled={!canNext}
        className={arrow}
        aria-label={`Go to ${monthLabel(next)}`}
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}
