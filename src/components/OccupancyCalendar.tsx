'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { monthCalendar, type CalendarNight, type CalendarStay, type StayRef } from '@/lib/calendar';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

const label = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
};

const platformLabel = (p?: string) =>
  !p ? null : p === 'booking' ? 'Booking.com' : p.charAt(0).toUpperCase() + p.slice(1);

/** What a square says about itself out loud, for a screen reader and the title. */
function describe(n: CalendarNight, fmt: (v: number) => string): string {
  const parts: string[] = [n.date];
  if (n.stay) {
    parts.push(n.stay.guest || 'booked');
    if (n.rate != null) parts.push(fmt(n.rate));
  } else if (!n.departure) {
    parts.push('open');
  }
  if (n.arrival) parts.push(`${n.arrival.guest || 'guest'} arrives`);
  if (n.departure) parts.push(`${n.departure.guest || 'guest'} leaves`);
  return parts.join(' · ');
}

/** The card that opens under a square: the whole reservation, both ends of it. */
function StayCard({ stay, arriving, fmt, href, side }: {
  stay: StayRef;
  /** True on the square where the stay begins, false where it only passes through. */
  arriving: boolean;
  fmt: (v: number) => string;
  href: string | null;
  /** Which way the card opens, so one over a Saturday does not hang off the
   *  edge of the month it belongs to. */
  side: 'left' | 'center' | 'right';
}) {
  const platform = platformLabel(stay.platform);
  const anchor = side === 'left' ? 'left-0'
    : side === 'right' ? 'right-0'
    : 'left-1/2 -translate-x-1/2';
  return (
    <div className={`absolute z-30 top-full ${anchor} mt-1 w-52 rounded-lg border border-slate-200 bg-white shadow-lg p-2.5 text-left pointer-events-none`}>
      <p className="text-xs font-semibold text-slate-800 truncate">{stay.guest || 'Booked'}</p>
      {platform && <p className="text-[10px] text-slate-400 mt-0.5">{platform}</p>}
      <div className="mt-2 space-y-0.5 text-[11px] text-slate-600">
        <p className="flex justify-between gap-3">
          <span className="text-slate-400">Check-in</span>
          <span className={arriving ? 'font-semibold text-slate-800' : ''}>{stay.checkIn}</span>
        </p>
        <p className="flex justify-between gap-3">
          <span className="text-slate-400">Check-out</span>
          <span>{stay.checkOut}</span>
        </p>
        <p className="flex justify-between gap-3">
          <span className="text-slate-400">{stay.nights} night{stay.nights === 1 ? '' : 's'}</span>
          <span className="font-medium text-slate-800">{fmt(stay.income)}</span>
        </p>
        {stay.nights > 1 && (
          <p className="flex justify-between gap-3">
            <span className="text-slate-400">Per night</span>
            <span>{fmt(stay.rate)}</span>
          </p>
        )}
      </div>
      {href && (
        <p className="mt-2 pt-2 border-t border-slate-100 text-[10px] text-emerald-700 flex items-center gap-1">
          Open the booking <ArrowRight className="w-2.5 h-2.5" />
        </p>
      )}
    </div>
  );
}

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
 *
 * A square is also the reservation it belongs to: hover it for the stay's two
 * ends and what it earned, click it to open the booking itself.
 */
export default function OccupancyCalendar({
  month, stays, today, compact = false, fmt, hrefForStay,
}: {
  /** `YYYY-MM`. */
  month: string;
  stays: readonly CalendarStay[];
  /** `YYYY-MM-DD`; the square for this date is ringed. */
  today?: string;
  /** Drop the rate from the squares, for a grid of several months. */
  compact?: boolean;
  fmt: (n: number) => string;
  /** Where a stay's square leads. Null for one with nowhere to go — a lease
   *  is not a booking, and has no row on the bookings page. */
  hrefForStay?: (stay: StayRef) => string | null;
}) {
  const cal = monthCalendar(stays, month);
  const [open, setOpen] = useState<string | null>(null);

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

        {cal.nights.map((n, i) => {
          // Which column of the week this square sits in, so its card can
          // open away from the nearest edge
          const col = (cal.leading + i) % 7;
          const side = col <= 1 ? 'left' as const : col >= 5 ? 'right' as const : 'center' as const;
          const isToday = today === n.date;
          const title = describe(n, fmt);
          // The stay this square is about: the one sleeping here, or — on a
          // checkout morning with nobody arriving — the one leaving.
          const subject = n.stay ?? n.departure;
          const href = subject && hrefForStay ? hrefForStay(subject) : null;
          const showing = open === n.date && subject;

          const body = (
            <>
              <span className={`${compact ? 'text-[9px]' : 'text-[11px]'} font-medium tabular-nums`}>
                {n.day}
              </span>
              {!compact && n.occupied && n.rate != null && (
                <span className="text-[9px] text-emerald-700/70 tabular-nums mt-0.5">
                  {fmt(n.rate)}
                </span>
              )}
              {/* The two ends of a stay, marked on the squares they fall on.
                  Both bars sit on the left, where the run they belong to is:
                  a solid one on the first night, a lighter one on the
                  checkout morning the stay ran into. A turnover day is sold
                  to whoever arrives, so it wears the arrival and says the
                  rest in its label — the two can never collide. */}
              {n.arrival && <span className="absolute inset-y-0 left-0 w-[3px] rounded-l bg-emerald-600" aria-hidden />}
              {n.departure && !n.occupied && (
                <span className="absolute inset-y-0 left-0 w-[3px] rounded-l bg-emerald-400" aria-hidden />
              )}
              {showing && subject && (
                <StayCard
                  stay={subject}
                  arriving={Boolean(n.arrival)}
                  fmt={fmt}
                  href={href}
                  side={side}
                />
              )}
            </>
          );

          // A checkout morning nobody has taken is not a night sold, but it is
          // not an ordinary empty square either — the stay ran into it.
          const tone = n.occupied
            ? 'bg-emerald-100 text-emerald-900'
            : n.departure
              ? 'bg-emerald-50 text-emerald-700/70'
              : 'bg-slate-50 text-slate-300';
          const shared = `relative rounded ${compact ? 'aspect-square' : 'min-h-[2.75rem]'}
            flex flex-col items-center justify-center leading-none w-full
            ${tone} ${isToday ? 'ring-2 ring-inset ring-slate-900/50' : ''}`;

          if (!subject) {
            return (
              <div key={n.date} role="gridcell" title={title} aria-label={title} className={shared}>
                {body}
              </div>
            );
          }

          const interactive = `${shared} transition-shadow hover:z-20 hover:ring-2 hover:ring-emerald-500/60
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500`;
          const hoverProps = {
            onMouseEnter: () => setOpen(n.date),
            onMouseLeave: () => setOpen(null),
            onFocus: () => setOpen(n.date),
            onBlur: () => setOpen(null),
          };

          return href ? (
            <Link
              key={n.date} href={href} role="gridcell" title={title} aria-label={`${title} — open the booking`}
              className={interactive} {...hoverProps}
            >
              {body}
            </Link>
          ) : (
            // Nowhere to go, but the stay still has details worth reading
            <div
              key={n.date} role="gridcell" tabIndex={0} title={title} aria-label={title}
              className={interactive} {...hoverProps}
            >
              {body}
            </div>
          );
        })}
      </div>
    </div>
  );
}
