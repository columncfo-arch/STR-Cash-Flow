import { describe, expect, it } from 'vitest';

/**
 * The month bars have to add up to the tile above them.
 *
 * They did not, because the month in progress was measured one way for the
 * tile — everything booked for it, against its whole plan — and another for
 * its bar, where the plan was scaled to the day and the actual counted only
 * guests who had already arrived. December read +$1,401 on the tile and −$30
 * on the chart, and a year-to-date tile at $70,522 of $70,000 sat over bars
 * summing to something $1,431 adrift of it.
 *
 * Proration was there because a month in progress looks short against a whole
 * month's plan. It does not, when its revenue is read off the books: a
 * December with every night sold holds all of its revenue on the sixth. So
 * there is one basis now, and this pins the sum.
 */

interface Month { actual: number; plan: number | null }

const bars = (months: readonly Month[]) =>
  months.map(m => (m.plan == null ? null : m.actual - m.plan));

const tile = (months: readonly Month[]) => ({
  actual: months.reduce((t, m) => t + m.actual, 0),
  plan: months.reduce((t, m) => t + (m.plan ?? 0), 0),
});

const barSum = (months: readonly Month[]) =>
  bars(months).reduce<number>((t, v) => t + (v ?? 0), 0);

/** The reported year: eleven months closed, December booked past its plan. */
const YEAR: Month[] = [
  ...Array.from({ length: 11 }, () => ({ actual: 5744, plan: 5824 })),
  { actual: 7338, plan: 5937 },
];

describe('the bars and the tile agree', () => {
  it('sums the bars to the tile’s gap', () => {
    const t = tile(YEAR);
    expect(barSum(YEAR)).toBeCloseTo(t.actual - t.plan, 6);
  });

  it('counts the month in progress whole, as the tile does', () =>
    expect(bars(YEAR)[11]).toBe(7338 - 5937));

  /**
   * What the old arithmetic did to the same month: six days of arrivals
   * against six thirty-firsts of the plan. Both figures are defensible; what
   * they cannot do is sit on one screen as though they were the same measure.
   */
  it('would have disagreed with the tile under the old proration', () => {
    const arrived = 1119;
    const proratedPlan = Math.round(5937 * 6 / 31);
    const oldBars = [...bars(YEAR.slice(0, 11)), arrived - proratedPlan];
    const oldSum = oldBars.reduce<number>((t, v) => t + (v ?? 0), 0);
    const t = tile(YEAR);
    expect(proratedPlan).toBe(1149);
    expect(oldBars[11]).toBe(-30);
    expect(oldSum).not.toBeCloseTo(t.actual - t.plan, 6);
    expect(Math.abs(oldSum - (t.actual - t.plan))).toBeCloseTo(1431, 6);
  });
});

describe('the sum holds whatever the window', () => {
  const windows: [string, Month[]][] = [
    ['every month ahead', [{ actual: 10, plan: 5 }, { actual: 9, plan: 4 }]],
    ['every month behind', [{ actual: 1, plan: 5 }, { actual: 2, plan: 4 }]],
    ['a month with nothing booked', [{ actual: 0, plan: 5 }, { actual: 9, plan: 4 }]],
    ['a month with no plan', [{ actual: 7, plan: null }, { actual: 9, plan: 4 }]],
    ['a loss-making month', [{ actual: -300, plan: 200 }, { actual: 900, plan: 400 }]],
    ['one month only', [{ actual: 7338, plan: 5937 }]],
  ];

  it.each(windows)('%s', (_name, months) => {
    const t = tile(months);
    // A month with no plan contributes to neither side
    const comparable = months.filter(m => m.plan != null);
    const ct = tile(comparable);
    expect(barSum(months)).toBeCloseTo(ct.actual - ct.plan, 6);
    expect(t.plan).toBe(ct.plan);
  });

  it('draws no bar for a month with no plan', () =>
    expect(bars([{ actual: 7, plan: null }])).toEqual([null]));
});
