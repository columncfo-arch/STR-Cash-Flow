import { describe, expect, it } from 'vitest';
import {
  isEmptyPlan, marginsOf, monthlyPlan, proposePlan, resolvePlan, spreadAcrossMonths,
  type PlanBasis, type PriorMargins,
} from '@/lib/plan';

const MARGINS: PriorMargins = { netRevenue: 0.85, operatingIncome: 0.6, contribution: 0.6 };

describe('resolvePlan — a layer nobody set', () => {
  it('derives from the gross goal at last year’s margin', () => {
    const r = resolvePlan({ grossRevenue: 100_000 }, null, MARGINS, 0);
    expect(r.netRevenue).toEqual({ value: 85_000, source: 'derived' });
    expect(r.operatingIncome).toEqual({ value: 60_000, source: 'derived' });
  });

  it('subtracts the mortgage once for cash flow rather than scaling it', () => {
    const r = resolvePlan({ grossRevenue: 100_000 }, null, MARGINS, 25_188);
    expect(r.netIncome).toEqual({ value: 60_000 - 25_188, source: 'derived' });
  });

  it('has no plan at all where there is no finished year to learn from', () => {
    const r = resolvePlan({ grossRevenue: 100_000 }, null, null, 25_188);
    expect(r.grossRevenue).toEqual({ value: 100_000, source: 'set' });
    expect(r.netRevenue).toEqual({ value: null, source: null });
    expect(r.operatingIncome).toEqual({ value: null, source: null });
    expect(r.netIncome).toEqual({ value: null, source: null });
  });

  it('has no plan for any layer where the gross goal itself is unset', () => {
    const r = resolvePlan(undefined, null, MARGINS, 25_188);
    for (const layer of Object.values(r)) expect(layer).toEqual({ value: null, source: null });
  });
});

describe('resolvePlan — a layer somebody set', () => {
  it('uses the figure as given, not the margin', () => {
    const r = resolvePlan({ grossRevenue: 100_000, operatingIncome: 40_000 }, null, MARGINS, 0);
    expect(r.operatingIncome).toEqual({ value: 40_000, source: 'set' });
    // The layers around it still derive
    expect(r.netRevenue.source).toBe('derived');
  });

  it('keeps a layer set to zero, which is a plan and not an absence', () => {
    const r = resolvePlan({ grossRevenue: 100_000, netIncome: 0 }, null, MARGINS, 25_188);
    expect(r.netIncome).toEqual({ value: 0, source: 'set' });
  });

  it('can be set with no prior year behind it, which is the point', () => {
    const plan = { grossRevenue: 36_000, netRevenue: 36_000, operatingIncome: 30_000, netIncome: 4_812 };
    const r = resolvePlan(plan, null, null, 25_188);
    for (const key of Object.keys(plan) as (keyof typeof plan)[]) {
      expect(r[key]).toEqual({ value: plan[key], source: 'set' });
    }
  });
});

describe('resolvePlan — the goal stored before plans existed', () => {
  it('still counts as the gross goal', () => {
    const r = resolvePlan(undefined, 70_000, MARGINS, 0);
    expect(r.grossRevenue).toEqual({ value: 70_000, source: 'set' });
    expect(r.netRevenue).toEqual({ value: 59_500, source: 'derived' });
  });

  it('gives way to an explicit plan', () => {
    const r = resolvePlan({ grossRevenue: 80_000 }, 70_000, MARGINS, 0);
    expect(r.grossRevenue.value).toBe(80_000);
  });
});

describe('marginsOf', () => {
  const basis: PlanBasis = {
    grossRevenue: 60_000, netRevenue: 51_000, operatingIncome: 36_000,
    netIncome: 10_812, piti: 25_188,
  };

  it('reads each layer as a share of gross', () => {
    const m = marginsOf(basis)!;
    expect(m.netRevenue).toBeCloseTo(0.85);
    expect(m.operatingIncome).toBeCloseTo(0.6);
  });

  it('takes contribution before the mortgage, so the payment is not a ratio', () => {
    const m = marginsOf(basis)!;
    expect(m.contribution).toBeCloseTo((10_812 + 25_188) / 60_000);
  });

  it('is null for a year that sold nothing', () => {
    expect(marginsOf({ ...basis, grossRevenue: 0 })).toBeNull();
  });
});

describe('proposePlan', () => {
  const lastYear: PlanBasis = {
    grossRevenue: 60_000, netRevenue: 51_000, operatingIncome: 36_000,
    netIncome: 10_812, piti: 25_188,
  };

  it('grows revenue and holds the margins', () => {
    const p = proposePlan(lastYear, 5);
    expect(p.grossRevenue).toBe(63_000);
    expect(p.netRevenue).toBe(53_550);
    expect(p.operatingIncome).toBe(37_800);
  });

  it('holds the mortgage at its own amount rather than growing it', () => {
    const p = proposePlan(lastYear, 5);
    // 63,000 at a 60% contribution margin, less the same payment as last year
    expect(p.netIncome).toBe(Math.round(63_000 * 0.6 - 25_188));
  });

  it('reproduces the basis at no growth', () => {
    const p = proposePlan(lastYear, 0);
    expect(p).toEqual({
      grossRevenue: 60_000, netRevenue: 51_000, operatingIncome: 36_000, netIncome: 10_812,
    });
  });

  it('proposes nothing from a year that sold nothing', () => {
    expect(proposePlan({ ...lastYear, grossRevenue: 0 }, 5)).toEqual({});
  });

  it('plans a lease from its contracted figures, with no history at all', () => {
    // A tenancy at $3,000 for seven months of the year, $2,099 of PITI a month,
    // and $1,400 of expenses. Rent carries no platform fee, so net revenue is
    // the whole of it.
    const rent = 21_000;
    const contracted: PlanBasis = {
      grossRevenue: rent, netRevenue: rent, operatingIncome: rent - 1_400,
      netIncome: rent - 1_400 - 2_099 * 7, piti: 2_099 * 7,
    };
    const p = proposePlan(contracted, 0);
    expect(p.grossRevenue).toBe(21_000);
    expect(p.netRevenue).toBe(21_000);
    expect(p.operatingIncome).toBe(19_600);
    expect(p.netIncome).toBe(19_600 - 14_693);
  });
});

describe('spreadAcrossMonths', () => {
  it('follows last year’s shape', () => {
    const prior = [1000, 1000, 1000, 1000, 1000, 2000, 2000, 2000, 1000, 1000, 1000, 1000];
    const split = spreadAcrossMonths(15_000, prior);
    expect(split[0]!).toBeCloseTo(1000);
    expect(split[5]!).toBeCloseTo(2000);
    expect(split.reduce<number>((s, v) => s + (v ?? 0), 0)).toBeCloseTo(15_000);
  });

  it('falls back to even twelfths with no shape to follow', () => {
    expect(spreadAcrossMonths(12_000, null)).toEqual(Array(12).fill(1000));
    expect(spreadAcrossMonths(12_000, Array(12).fill(0))).toEqual(Array(12).fill(1000));
  });

  it('is twelve nulls where there is no goal', () => {
    expect(spreadAcrossMonths(null, null)).toEqual(Array(12).fill(null));
    expect(spreadAcrossMonths(0, null)).toEqual(Array(12).fill(null));
  });
});

describe('monthlyPlan', () => {
  const shape = [1000, 1000, 1000, 1000, 1000, 2000, 2000, 2000, 1000, 1000, 1000, 1000];

  it('spreads a revenue layer on last year’s shape', () => {
    const m = monthlyPlan('grossRevenue', 15_000, shape, 2_099);
    expect(m[0]!).toBeCloseTo(1000);
    expect(m[5]!).toBeCloseTo(2000);
    expect(m.reduce<number>((s, v) => s + (v ?? 0), 0)).toBeCloseTo(15_000);
  });

  it('charges the mortgage whole in every month rather than scaling it', () => {
    const piti = 2_000;
    const m = monthlyPlan('netIncome', 12_000, null, piti);
    // 12,000 + 24,000 spread evenly is 3,000 a month, less the payment
    expect(m.every(v => v === 1_000)).toBe(true);
    expect(m.reduce<number>((s, v) => s + (v ?? 0), 0)).toBeCloseTo(12_000);
  });

  it('still sums to the year on an uneven shape', () => {
    const m = monthlyPlan('netIncome', 12_000, shape, 2_099);
    expect(m.reduce<number>((s, v) => s + (v ?? 0), 0)).toBeCloseTo(12_000);
    // A busy month keeps more of it; the payment did not move
    expect(m[5]!).toBeGreaterThan(m[0]!);
  });

  it('is twelve nulls with no plan', () => {
    expect(monthlyPlan('operatingIncome', null, shape, 0)).toEqual(Array(12).fill(null));
  });
});

describe('isEmptyPlan', () => {
  it('is true for nothing and for a plan of nothing', () => {
    expect(isEmptyPlan(undefined)).toBe(true);
    expect(isEmptyPlan({})).toBe(true);
  });

  it('is false once any layer holds a figure, zero included', () => {
    expect(isEmptyPlan({ netIncome: 0 })).toBe(false);
    expect(isEmptyPlan({ grossRevenue: 70_000 })).toBe(false);
  });
});
