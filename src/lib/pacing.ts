// Shared status bands for the dashboard and forecast status tiles.
//
// Kept in one place so a threshold change cannot leave two pages disagreeing
// about what counts as behind.

export type PacingStatus = { label: string; color: string };

/** Within this many percent of the goal counts as meeting it. */
const BAND_PCT = 5;

/**
 * Within 5% of the goal — at, above, or short by up to 5% — is on track; a
 * wider shortfall is behind. `met` short-circuits the bands when the goal has
 * already been reached.
 *
 * The variance is banded as displayed rather than raw, so a caption reading
 * 5.0% never sits beside "Behind" because the real figure was 5.04%.
 */
export function pacingStatus(
  variancePct: number | null | undefined,
  met?: { reached: boolean; label: string },
): PacingStatus {
  if (met?.reached) return { label: met.label, color: 'text-emerald-600' };
  if (variancePct == null) return { label: '—', color: 'text-slate-900' };
  const shown = parseFloat(variancePct.toFixed(1));
  if (shown >= -BAND_PCT) return { label: 'On Track', color: 'text-emerald-600' };
  return { label: 'Behind', color: 'text-red-600' };
}

/**
 * How far a figure has got towards its plan, as a percentage where 100% is
 * exactly on plan.
 *
 * Measured against the size of the plan rather than against the plan itself,
 * which is what makes it hold when the plan is a loss. A month planned to lose
 * $1,084 that came in at $84 has beaten its plan comfortably and reads over
 * 200%; dividing one by the other would have called that −8%, and the rule it
 * replaces — a share only where the plan was above zero — drew no ring at all
 * for the one case where the news was best.
 *
 * For a plan above zero this is exactly actual ÷ plan, so nothing that already
 * read sensibly moves by a point.
 */
export function planShare(actual: number, plan: number | null | undefined): number | null {
  if (plan == null || plan === 0) return null;
  const share = (1 + (actual - plan) / Math.abs(plan)) * 100;
  // A plan small enough to make the share absurd is not a plan to measure
  // against. Cash flow planned at $1 and earning $4,834 is 483,400% of it,
  // which overflowed the ring and said nothing — the plan figure and the
  // verdict beside it carry that case instead.
  return Math.abs(share) > MAX_SHARE_PCT ? null : share;
}

/** Past this, a percentage of the plan has stopped meaning anything. */
const MAX_SHARE_PCT = 1000;

/**
 * The same band, read against where the period should be by now rather than
 * against its final goal — so earning 60% of a month's target says something
 * different on the 17th than on the 28th.
 *
 * Clearing the bar is worth distinguishing from merely holding it, so this one
 * has three labels where pacingStatus has two.
 */
export function paceStatus(variancePct: number | null | undefined): PacingStatus {
  if (variancePct == null) return { label: '—', color: 'text-slate-900' };
  const shown = parseFloat(variancePct.toFixed(1));
  if (shown >= BAND_PCT) return { label: 'Ahead', color: 'text-emerald-600' };
  if (shown >= -BAND_PCT) return { label: 'On Pace', color: 'text-emerald-600' };
  return { label: 'Behind', color: 'text-red-600' };
}

// ── Against the same window a year earlier ───────────────────────────────────

/** How a window compares with the same window a year before. */
export interface YoyChange {
  /** The change as a percentage of last year, or null where none can be taken. */
  pct: number | null;
  /** The change in money, which is always available once there is a prior figure. */
  delta: number;
  /** What to call it: up, down, flat, or the first year of trading. */
  label: string;
  color: string;
}

/**
 * This window against the same months a year ago.
 *
 * A percentage needs a prior figure with a sign to divide by. Growing from
 * nothing is not "infinity percent" and growing from a loss to a smaller loss
 * is not a fall, so both are reported in words and money rather than forced
 * into a ratio that would read backwards.
 */
export function yoyChange(actual: number, prior: number | null | undefined): YoyChange | null {
  if (prior == null) return null;
  const delta = actual - prior;
  const flat = { pct: 0, delta: 0, label: 'Level with last year', color: 'text-slate-400' };
  const up = delta > 0;
  const tone = up ? 'text-emerald-600' : 'text-red-500';

  if (prior === 0) {
    if (delta === 0) return flat;
    return { pct: null, delta, label: up ? 'New this year' : 'Down from nothing', color: tone };
  }
  // A year that lost money is a baseline you can be above or below, but the
  // ratio flips sign against a negative denominator and would call a recovery
  // a fall. The magnitude is what the division is for.
  const pct = (delta / Math.abs(prior)) * 100;
  if (parseFloat(pct.toFixed(1)) === 0) return flat;
  const shown = `${up ? '+' : '−'}${Math.abs(pct).toFixed(Math.abs(pct) < 10 ? 1 : 0)}%`;
  return {
    pct,
    delta,
    label: Math.abs(pct) > MAX_SHARE_PCT ? `${up ? 'Up' : 'Down'} sharply on last year` : `${shown} vs last year`,
    color: tone,
  };
}

/**
 * The same comparison for a figure that is already a percentage.
 *
 * Occupancy at 62% against 55% last year is up seven points, not up 12.7%.
 * Both are arithmetically true and only one is what anyone means, so a rate
 * is compared in points and never handed to `yoyChange`, whose percentage
 * of a percentage would read as a far bigger move than it is.
 */
export function yoyPoints(
  actual: number | null | undefined,
  prior: number | null | undefined,
): YoyChange | null {
  if (actual == null || prior == null) return null;
  const delta = actual - prior;
  const shown = parseFloat(delta.toFixed(1));
  if (shown === 0) return { pct: 0, delta: 0, label: 'Level with last year', color: 'text-slate-400' };
  return {
    pct: null,
    delta,
    label: `${shown > 0 ? '+' : '−'}${Math.abs(shown).toFixed(1)} pts vs last year`,
    color: shown > 0 ? 'text-emerald-600' : 'text-red-500',
  };
}
