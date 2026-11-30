import { describe, expect, it } from 'vitest';

/**
 * The rule the annual projection broke: a forecast of the year cannot come in
 * below the money the year has already taken.
 *
 * The projection is closed months as they came out, plus an estimate for each
 * month still open. When the pickup model cannot produce an estimate it falls
 * back to that month's plan — and a property running ahead of plan has months
 * already holding more than their plans allowed for, so the fallback dragged
 * the year's projection below its own actuals. Reported as a tile reading
 * $68,241 actual beside $67,548 projected, for the same twelve months.
 *
 * `project` below mirrors the component's arithmetic so the property can be
 * pinned without standing up the whole dashboard.
 */

interface Month {
  /** What the month has taken so far. */
  actual: number;
  /** What it was held to. */
  plan: number;
  /** What pickup expects it to finish at, where it can say. */
  pickup?: number | null;
}

/** Closed months as they came out, plus an estimate for each still open. */
function project(months: readonly Month[], currentIdx: number): number {
  const closed = months.slice(0, currentIdx).reduce((t, m) => t + m.actual, 0);
  const ahead = months.slice(currentIdx).reduce((t, m) => {
    const estimate = m.pickup ?? m.plan;
    // The floor: a month cannot be projected at less than it already holds.
    return t + Math.max(estimate, m.actual);
  }, 0);
  return closed + ahead;
}

const yearTotal = (months: readonly Month[]) => months.reduce((t, m) => t + m.actual, 0);

describe('a year running ahead of plan', () => {
  // Ten closed months, then November and December both holding more than
  // their plans allowed for — the shape that produced the contradiction
  const months: Month[] = [
    ...Array.from({ length: 10 }, () => ({ actual: 5800, plan: 5500, pickup: null })),
    { actual: 5600, plan: 5000, pickup: null },
    { actual: 4641, plan: 4300, pickup: null },
  ];
  const currentIdx = 10;

  it('no longer projects the year below what it has taken', () =>
    expect(project(months, currentIdx)).toBeGreaterThanOrEqual(yearTotal(months)));

  it('would have undershot without the floor', () => {
    const unfloored = months.slice(0, currentIdx).reduce((t, m) => t + m.actual, 0)
      + months.slice(currentIdx).reduce((t, m) => t + (m.pickup ?? m.plan), 0);
    expect(unfloored).toBeLessThan(yearTotal(months));
  });

  it('takes the plan only where it exceeds what is booked', () => {
    const thin: Month[] = [
      { actual: 1000, plan: 1000, pickup: null },
      { actual: 200, plan: 3000, pickup: null }, // barely started, plan still stands
    ];
    expect(project(thin, 1)).toBe(1000 + 3000);
  });
});

describe('the floor leaves a well-behaved year alone', () => {
  // Every open month is behind its plan, so the plan is the better estimate
  // and the floor never binds
  const months: Month[] = [
    ...Array.from({ length: 10 }, () => ({ actual: 5000, plan: 5000, pickup: null })),
    { actual: 1200, plan: 5000, pickup: null },
    { actual: 0, plan: 5000, pickup: null },
  ];

  it('still projects above the actuals', () =>
    expect(project(months, 10)).toBe(50_000 + 5000 + 5000));

  it('does not let a part-finished month pull the year down', () =>
    expect(project(months, 10)).toBeGreaterThan(yearTotal(months)));
});

describe('where pickup can speak, it is floored too', () => {
  it('uses pickup when it exceeds what is booked', () => {
    const months: Month[] = [{ actual: 2000, plan: 1500, pickup: 3200 }];
    expect(project(months, 0)).toBe(3200);
  });

  it('never drops below the books even if pickup reads low', () => {
    const months: Month[] = [{ actual: 2000, plan: 1500, pickup: 1800 }];
    expect(project(months, 0)).toBe(2000);
  });
});

describe('the invariant, whatever the shape of the year', () => {
  const shapes: [string, Month[], number][] = [
    ['ahead of plan', [{ actual: 900, plan: 500, pickup: null }], 0],
    ['behind plan', [{ actual: 100, plan: 500, pickup: null }], 0],
    ['exactly on plan', [{ actual: 500, plan: 500, pickup: null }], 0],
    ['nothing booked', [{ actual: 0, plan: 500, pickup: null }], 0],
    ['no plan at all', [{ actual: 700, plan: 0, pickup: null }], 0],
    ['all months closed', [{ actual: 700, plan: 500, pickup: null }], 1],
  ];

  it.each(shapes)('never projects under the actuals: %s', (_name, months, idx) =>
    expect(project(months, idx)).toBeGreaterThanOrEqual(yearTotal(months)));
});

/**
 * A loss-making layer is the one case where flooring could misfire: the month
 * in progress carries all of its costs and only part of its revenue, so its
 * actual is deeply negative. The floor must not mistake that for a result.
 */
describe('a layer that can go negative', () => {
  it('keeps the plan when the month in progress is still underwater', () => {
    const months: Month[] = [
      { actual: 900, plan: 800, pickup: null },
      { actual: -2400, plan: 600, pickup: null }, // costs landed, revenue has not
    ];
    expect(project(months, 1)).toBe(900 + 600);
  });

  it('takes the actual once it has overtaken the plan', () => {
    const months: Month[] = [
      { actual: 900, plan: 800, pickup: null },
      { actual: 1500, plan: 600, pickup: null },
    ];
    expect(project(months, 1)).toBe(900 + 1500);
  });
});
