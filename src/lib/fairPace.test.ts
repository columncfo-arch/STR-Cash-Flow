import { describe, expect, it } from 'vitest';

/**
 * Pace compares what a layer has earned against what it was meant to have
 * earned *by now*. That only means anything if both sides cover the same
 * months.
 *
 * They did not. The plan was built month by month — closed months in full, the
 * month in progress scaled by the days gone, months still ahead counting
 * nothing — while the actual was simply the window's total, future months
 * included. On a window running to December that put December's confirmed
 * bookings in the numerator against a plan that stopped at today, reading 107%
 * of plan on a year sitting at $68,241 against a $70,000 plan.
 *
 * `pace` below mirrors the component's arithmetic so the property can be pinned
 * without standing up the dashboard.
 */

interface Month {
  /** Everything the month holds, whenever it was earned. */
  actual: number;
  /** What the month holds from stays that have already arrived. */
  toDate: number;
  plan: number;
}

type Standing = 'closed' | 'current' | 'ahead';

const standingOf = (i: number, currentIdx: number): Standing =>
  i < currentIdx ? 'closed' : i === currentIdx ? 'current' : 'ahead';

function pace(months: readonly Month[], currentIdx: number, elapsed: number) {
  let plan = 0;
  let actual = 0;
  months.forEach((m, i) => {
    switch (standingOf(i, currentIdx)) {
      case 'closed':
        plan += m.plan; actual += m.actual; break;
      case 'current':
        plan += m.plan * elapsed; actual += m.toDate; break;
      case 'ahead':
        break; // neither side counts a month that has not begun
    }
  });
  return { plan, actual, pct: plan === 0 ? null : (actual / plan) * 100 };
}

/** The reported shape: a full-year window, ahead on paper, behind in truth. */
const YEAR: Month[] = [
  ...Array.from({ length: 10 }, () => ({ actual: 5800, toDate: 5800, plan: 5800 })),
  { actual: 5600, toDate: 5600, plan: 5600 },   // the month in progress, essentially done
  { actual: 4641, toDate: 0, plan: 6400 },      // December: booked, not yet arrived
];

describe('a window running past today', () => {
  // November is the month in progress and all but over; December is ahead
  const r = pace(YEAR, 10, 1);

  it('leaves December out of the actual, as it leaves it out of the plan', () =>
    expect(r.actual).toBe(58_000 + 5600));

  it('no longer reads ahead of a plan it is behind', () => {
    expect(r.pct).toBeCloseTo(100, 6);
    expect(r.pct).toBeLessThan(107);
  });

  it('would have read over 100% with December counted on one side only', () => {
    const lopsided = (58_000 + 5600 + 4641) / (58_000 + 5600) * 100;
    expect(lopsided).toBeGreaterThan(107);
  });

  // The whole-window comparison is a different question, and the ring on the
  // tile is what answers it
  it('is not the same as the whole window against the whole plan', () => {
    const whole = YEAR.reduce((t, m) => t + m.actual, 0)
      / YEAR.reduce((t, m) => t + m.plan, 0) * 100;
    expect(whole).toBeLessThan(100);
    expect(whole).not.toBeCloseTo(r.pct!, 6);
  });
});

describe('the month in progress', () => {
  const months: Month[] = [
    { actual: 5000, toDate: 5000, plan: 5000 },
    { actual: 4000, toDate: 1000, plan: 4000 }, // half gone, a quarter arrived
  ];

  it('counts only the stays that have arrived', () =>
    expect(pace(months, 1, 0.5).actual).toBe(6000));

  it('holds them to the share of the plan that has elapsed', () =>
    expect(pace(months, 1, 0.5).plan).toBe(7000));

  /**
   * The reason the plan prorates at all: mid-month a whole month's plan against
   * a part month's earnings reads behind for no reason but the date.
   */
  it('does not read behind merely for being mid-month', () => {
    const onTrack: Month[] = [{ actual: 4000, toDate: 2000, plan: 4000 }];
    expect(pace(onTrack, 0, 0.5).pct).toBeCloseTo(100, 6);
  });
});

describe('windows with nothing ahead of them', () => {
  const closed: Month[] = Array.from({ length: 3 }, () => ({
    actual: 5000, toDate: 5000, plan: 4000,
  }));

  it('reads a finished window as its plain result', () =>
    expect(pace(closed, 3, 1).pct).toBeCloseTo(125, 6));

  it('reports nothing where no plan has elapsed', () =>
    expect(pace([{ actual: 900, toDate: 0, plan: 500 }], 0, 0).pct).toBeNull());
});

describe('the two sides always cover the same months', () => {
  const shapes: [string, Month[], number][] = [
    ['one month ahead', [{ actual: 1, toDate: 1, plan: 1 }, { actual: 9, toDate: 0, plan: 1 }], 0],
    ['many months ahead', [
      { actual: 5, toDate: 5, plan: 5 },
      { actual: 9, toDate: 0, plan: 5 },
      { actual: 9, toDate: 0, plan: 5 },
    ], 0],
    ['nothing ahead', [{ actual: 5, toDate: 5, plan: 5 }], 1],
  ];

  it.each(shapes)('a future month changes neither side: %s', (_n, months, idx) => {
    const withFuture = pace(months, idx, 1);
    const trimmed = pace(months.slice(0, idx + 1), idx, 1);
    expect(withFuture.actual).toBe(trimmed.actual);
    expect(withFuture.plan).toBe(trimmed.plan);
  });
});
