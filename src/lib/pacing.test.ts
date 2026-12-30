import { describe, expect, it } from 'vitest';
import { paceStatus, pacingStatus, planShare, yoyChange, yoyPoints } from '@/lib/pacing';

describe('a share of plan, where 100% is exactly on plan', () => {
  // The case this was written for: a month planned to lose money that did not.
  // The rule it replaced produced a share only where the plan was above zero,
  // so it drew nothing at all for the one case where the news was best.
  it('runs over 100% when a planned loss has been beaten', () =>
    expect(planShare(84, -1084)).toBeCloseTo(207.7, 1));

  it('reads exactly 100% on a planned loss met exactly', () =>
    expect(planShare(-1084, -1084)).toBe(100));

  it('reads over 100% for a smaller loss than planned', () =>
    expect(planShare(-385, -1943)).toBeCloseTo(180.2, 1));

  it('falls short for a bigger loss than planned', () =>
    expect(planShare(-1500, -1084)).toBeCloseTo(61.6, 1));

  it('reaches nothing at twice the planned loss', () =>
    expect(planShare(-2168, -1084)).toBeCloseTo(0, 6));

  it('goes negative beyond that, for the ring to clamp', () =>
    expect(planShare(-3000, -1084)).toBeLessThan(0));
});

describe('nothing that already read sensibly moves', () => {
  it('is actual ÷ plan on plan', () => expect(planShare(4536, 4536)).toBe(100));
  it('is actual ÷ plan half way', () => expect(planShare(2268, 4536)).toBe(50));
  it('is actual ÷ plan over plan', () => expect(planShare(6900, 4536)).toBeCloseTo(152.1, 1));

  it('matches the rule it replaced wherever the plan is above zero', () =>
    expect(planShare(6210, 4061)).toBeCloseTo((6210 / 4061) * 100, 6));
});

describe('no plan draws no ring', () => {
  it('returns null for a plan of zero', () => expect(planShare(500, 0)).toBeNull());
  it('returns null for an absent plan', () => expect(planShare(500, null)).toBeNull());
  it('returns null for an undefined plan', () => expect(planShare(500, undefined)).toBeNull());
});

// A ring and the words printed beside it must never land on opposite sides of
// plan, whatever the signs are.
describe('the ring and the verdict beside it agree', () => {
  const cases: [number, number][] = [
    [84, -1084], [-385, -1943], [6900, 4536], [-1500, -1084], [2000, 4536], [-1084, -1084],
  ];

  it.each(cases)('agree for %d of %d', (actual, plan) => {
    const share = planShare(actual, plan)!;
    const verdict = pacingStatus(((actual - plan) / Math.abs(plan)) * 100);
    // The same ±5% band, read off the ring and off the words
    expect(share >= 95).toBe(verdict.label !== 'Behind');
  });
});

describe('the status bands themselves', () => {
  it('calls an absent variance nothing at all', () => expect(pacingStatus(null).label).toBe('—'));
  it('holds the band at 5% short', () => expect(pacingStatus(-5).label).toBe('On Track'));
  it('breaks the band past 5% short', () => expect(pacingStatus(-5.1).label).toBe('Behind'));

  // Banded as displayed rather than raw, so a caption reading 5.0% never sits
  // beside "Behind" because the real figure was 5.04%
  it('bands on the figure as shown, not the figure as held', () =>
    expect(pacingStatus(-5.04).label).toBe('On Track'));

  it('distinguishes clearing the bar from holding it', () => {
    expect(paceStatus(6).label).toBe('Ahead');
    expect(paceStatus(0).label).toBe('On Pace');
    expect(paceStatus(-6).label).toBe('Behind');
  });

  it('short-circuits the bands once the goal is reached', () =>
    expect(pacingStatus(-80, { reached: true, label: 'Target met' }).label).toBe('Target met'));
});

describe('planShare against a plan too small to divide by', () => {
  it('declines to give a share when the figure dwarfs the plan', () => {
    // Cash flow planned at $1 and earning $4,834: a real result against a
    // plan that rounds to nothing, and 483,400% is not how to say it
    expect(planShare(4834, 1)).toBeNull();
  });

  it('still gives one at the edge of sense', () => {
    expect(planShare(1000, 100)).toBe(1000);
    expect(planShare(1001, 100)).toBeNull();
  });

  it('declines for a plan dwarfed in the other direction too', () => {
    expect(planShare(-4834, 1)).toBeNull();
  });

  it('leaves ordinary shares alone', () => {
    expect(planShare(70862, 70000)).toBeCloseTo(101.23, 1);
    expect(planShare(49834, 45001)).toBeCloseTo(110.74, 1);
  });
});

// ── Against the same window a year earlier ───────────────────────────────────
describe('comparing a window with the year before it', () => {
  it('takes no view where last year is unknown', () => {
    expect(yoyChange(5_000, null)).toBeNull();
    expect(yoyChange(5_000, undefined)).toBeNull();
  });

  it('reads a rise as a percentage of last year', () => {
    const up = yoyChange(11_500, 10_000)!;
    expect(up.pct).toBeCloseTo(15, 6);
    expect(up.delta).toBe(1_500);
    expect(up.label).toBe('+15% vs last year');
    expect(up.color).toBe('text-emerald-600');
  });

  it('reads a fall with a true minus sign and the red of a miss', () => {
    const down = yoyChange(8_000, 10_000)!;
    expect(down.pct).toBeCloseTo(-20, 6);
    expect(down.label).toBe('−20% vs last year');
    expect(down.color).toBe('text-red-500');
  });

  it('keeps a decimal only while the change is small enough to need one', () => {
    expect(yoyChange(10_250, 10_000)!.label).toBe('+2.5% vs last year');
    expect(yoyChange(13_000, 10_000)!.label).toBe('+30% vs last year');
  });

  it('calls a change too small to show level rather than rounding it to +0%', () => {
    const flat = yoyChange(10_004, 10_000)!;
    expect(flat.label).toBe('Level with last year');
    expect(flat.color).toBe('text-slate-400');
  });

  it('does not divide by a year that earned nothing', () => {
    const fresh = yoyChange(9_000, 0)!;
    expect(fresh.pct).toBeNull();
    expect(fresh.delta).toBe(9_000);
    expect(fresh.label).toBe('New this year');
  });

  it('treats nothing against nothing as level, not as new', () =>
    expect(yoyChange(0, 0)!.label).toBe('Level with last year'));

  // The trap: -2,000 against -10,000 is an $8,000 improvement. Dividing by a
  // negative prior without taking its magnitude would report -80%, painting
  // the best news of the year red.
  it('calls a shrinking loss an improvement, not a fall', () => {
    const better = yoyChange(-2_000, -10_000)!;
    expect(better.delta).toBe(8_000);
    expect(better.pct).toBeCloseTo(80, 6);
    expect(better.color).toBe('text-emerald-600');
  });

  it('calls a deepening loss a fall', () => {
    const worse = yoyChange(-15_000, -10_000)!;
    expect(worse.pct).toBeCloseTo(-50, 6);
    expect(worse.color).toBe('text-red-500');
  });

  it('stops quoting a percentage once it has stopped meaning anything', () =>
    expect(yoyChange(500_000, 100)!.label).toBe('Up sharply on last year'));
});

// ── A rate against the same window a year earlier ────────────────────────────
describe('comparing a percentage with the year before it', () => {
  it('reports a rise in points, not as a percentage of a percentage', () => {
    const up = yoyPoints(62, 55)!;
    expect(up.delta).toBeCloseTo(7, 6);
    expect(up.label).toBe('+7.0 pts vs last year');
    expect(up.color).toBe('text-emerald-600');
    // The reading this exists to avoid: 62 over 55 is +12.7%, which sounds
    // like twice the move that seven points is.
    expect(yoyChange(62, 55)!.label).toBe('+13% vs last year');
  });

  it('reports a fall in points', () => {
    const down = yoyPoints(48.2, 55)!;
    expect(down.label).toBe('−6.8 pts vs last year');
    expect(down.color).toBe('text-red-500');
  });

  it('calls a move too small to show level', () =>
    expect(yoyPoints(62.03, 62)!.label).toBe('Level with last year'));

  it('takes no view where either side is unknown', () => {
    expect(yoyPoints(null, 55)).toBeNull();
    expect(yoyPoints(62, null)).toBeNull();
  });

  // Zero is a real occupancy, unlike a zero denominator in a ratio
  it('compares against a year that sold nothing', () =>
    expect(yoyPoints(31.5, 0)!.label).toBe('+31.5 pts vs last year'));
});
