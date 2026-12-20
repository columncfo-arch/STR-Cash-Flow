/**
 * A property's plan for a year, layer by layer.
 *
 * Only gross revenue ever had a goal anybody set. The layers beneath it were
 * derived — the gross goal kept at last year's margins — which works for a unit
 * with a year of history behind it and fails completely for one without: no
 * finished year means no margins, so three of the four cards read "no plan set"
 * and nothing can be paced. Worse, a derived goal cannot be disagreed with. An
 * owner who intends to spend on the place this year has no way to say so.
 *
 * So each layer can now be set outright, per property, per year. A layer left
 * alone still derives, so nothing an existing property shows moves until
 * someone types a number over it.
 */

import type { PropertyPlan } from '@/types';

export type PlanKey = 'grossRevenue' | 'netRevenue' | 'operatingIncome' | 'netIncome';

export const PLAN_LAYERS: { key: PlanKey; label: string; tip: string; color: string }[] = [
  { key: 'grossRevenue', label: 'Gross Revenue', color: '#10b981', tip: 'Everything guests and tenants pay, before any deduction.' },
  { key: 'netRevenue', label: 'Net Revenue', color: '#0ea5e9', tip: 'After platform fees, platform-remitted tax and refunds. Rent carries none of these.' },
  { key: 'operatingIncome', label: 'NOI', color: '#8b5cf6', tip: 'Net revenue less operating expenses, including the property tax and insurance paid inside the mortgage — what the property earns before anything goes to a lender. Capital spend is excluded.' },
  { key: 'netIncome', label: 'Cash Flow', color: '#6366f1', tip: 'After every cost including the whole mortgage payment.' },
];

/** What each layer kept of gross in a finished year. */
export interface PriorMargins {
  netRevenue: number;
  operatingIncome: number;
  /**
   * NOI before the mortgage, as a share of gross. Kept separate from
   * `operatingIncome` because cash flow subtracts the payment once, at the
   * window's own length, rather than scaling a fixed cost with takings.
   */
  contribution: number;
}

/** Where a layer's figure came from, which is the difference between a goal and a guess. */
export type PlanSource = 'set' | 'derived';

export interface ResolvedLayer {
  value: number | null;
  /** Null together with `value`: this layer has no plan at all. */
  source: PlanSource | null;
}

/**
 * Every layer's plan for the year, and whether it was set or derived.
 *
 * `legacyGross` is the gross goal as it was stored before plans existed — the
 * revenue override on the year. It is still honoured, so a target set on the
 * dashboard last week is not quietly dropped by this; an explicit plan wins
 * over it.
 */
export function resolvePlan(
  plan: PropertyPlan | undefined,
  legacyGross: number | null,
  margins: PriorMargins | null,
  annualPITI: number,
): Record<PlanKey, ResolvedLayer> {
  const gross = plan?.grossRevenue ?? legacyGross ?? null;
  const derived = (share: number | null, less = 0): ResolvedLayer =>
    gross != null && share != null
      ? { value: gross * share - less, source: 'derived' }
      : { value: null, source: null };

  const set = (v: number | undefined): ResolvedLayer | null =>
    v == null ? null : { value: v, source: 'set' };

  return {
    grossRevenue: gross == null ? { value: null, source: null } : { value: gross, source: 'set' },
    netRevenue: set(plan?.netRevenue) ?? derived(margins?.netRevenue ?? null),
    operatingIncome: set(plan?.operatingIncome) ?? derived(margins?.operatingIncome ?? null),
    netIncome: set(plan?.netIncome) ?? derived(margins?.contribution ?? null, annualPITI),
  };
}

/** A finished year, or a year's worth of contracted figures, to plan from. */
export interface PlanBasis {
  grossRevenue: number;
  netRevenue: number;
  operatingIncome: number;
  /** After the whole mortgage payment. */
  netIncome: number;
  /** The year's mortgage payments, which the proposal holds rather than grows. */
  piti: number;
}

/** Margins of a basis year, or null when it sold nothing to take a margin of. */
export function marginsOf(basis: PlanBasis): PriorMargins | null {
  if (basis.grossRevenue <= 0) return null;
  return {
    netRevenue: basis.netRevenue / basis.grossRevenue,
    operatingIncome: basis.operatingIncome / basis.grossRevenue,
    contribution: (basis.netIncome + basis.piti) / basis.grossRevenue,
  };
}

/**
 * A plan proposed from what the property has actually done.
 *
 * Revenue grows by `growthPct`; the margins it ran at are held; the mortgage is
 * held at its own amount rather than scaled, because the payment does not move
 * with takings. Every layer comes back set, so the proposal is a starting point
 * to argue with rather than four more derived figures.
 *
 * The basis need not be a finished year. A unit let on a lease signed for next
 * year has no history and does not need any: its contracted rent, its known
 * costs and its payment are a better plan than anything growth applied to zero
 * could produce. Pass those as the basis with no growth.
 */
export function proposePlan(basis: PlanBasis, growthPct: number): PropertyPlan {
  const margins = marginsOf(basis);
  if (!margins) return {};
  const gross = Math.round(basis.grossRevenue * (1 + growthPct / 100));
  return {
    grossRevenue: gross,
    netRevenue: Math.round(gross * margins.netRevenue),
    operatingIncome: Math.round(gross * margins.operatingIncome),
    netIncome: Math.round(gross * margins.contribution - basis.piti),
  };
}

/**
 * How a year's goal lands in each month.
 *
 * A goal spread evenly calls a January ahead and a July behind for reasons that
 * have nothing to do with how either was run, so it follows last year's shape
 * where there is one and falls back to even twelfths where there is not.
 */
export function spreadAcrossMonths(annual: number | null, priorMonthly: number[] | null): (number | null)[] {
  if (annual == null || annual <= 0) return Array(12).fill(null);
  const total = priorMonthly?.reduce((s, v) => s + v, 0) ?? 0;
  if (!priorMonthly || total <= 0) return Array(12).fill(annual / 12);
  return priorMonthly.map(v => (v / total) * annual);
}

/**
 * One layer's plan, month by month.
 *
 * Cash flow is spread before the mortgage and charged it whole in each month,
 * because the payment is fixed: scaling it with revenue would plan a thin month
 * to pay less of it than a busy one. Every other layer moves with revenue and
 * is spread as it is.
 */
export function monthlyPlan(
  key: PlanKey,
  annual: number | null,
  priorMonthly: number[] | null,
  monthlyPITI: number,
): (number | null)[] {
  if (annual == null) return Array(12).fill(null);
  if (key !== 'netIncome') return spreadAcrossMonths(annual, priorMonthly);
  return spreadAcrossMonths(annual + monthlyPITI * 12, priorMonthly)
    .map(v => (v == null ? null : v - monthlyPITI));
}

/** Does this plan hold any figure at all? */
export function isEmptyPlan(plan: PropertyPlan | undefined): boolean {
  return !plan || Object.values(plan).every(v => v == null);
}
