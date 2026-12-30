'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Building2, Plus } from 'lucide-react';
import { pacingStatus, planShare, yoyChange } from '@/lib/pacing';
import { PLAN_LAYERS, monthlyPlan, resolvePlan, type PlanKey } from '@/lib/plan';
import { YearMonthChart, type ChartSeries, type MonthDatum } from '@/components/YearMonthChart';
import { seriesColor } from '@/lib/seriesColors';
import PacingRing from '@/components/PacingRing';
import InfoTip from '@/components/InfoTip';
import AddPropertyForm from '@/components/AddPropertyForm';
import type { PortfolioEntry, Milestone } from '@/app/api/portfolio/route';
import type { PropertyModel } from '@/types';
import { isoDate } from '@/lib/dateRange';

const MONTHS_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/** The four layers of the money, outermost first — the same four the plan is
 *  set in, so a card here and a field there cannot mean different things. */
const LAYERS = PLAN_LAYERS;

type LayerKey = PlanKey;

const rowsForModel = (rows: Row[], model: PropertyModel | 'all') =>
  model === 'all' ? rows : rows.filter(r => r.model === model);

/** One property's figures for the window in view. */
interface Row {
  id: string;
  name: string;
  grossRevenue: number;
  netRevenue: number;
  operatingIncome: number;
  netIncome: number;
  model: PropertyModel;
  nights: number;
  /** Rent, of the gross above. A mixed unit can then be read either way. */
  leaseRevenue: number;
  occupancy: number;
  /**
   * Revenue ÷ nights sold. A lease sells no nights, so a unit let only on
   * leases shows nothing here rather than a figure that invites comparison
   * with a nightly rate.
   */
  adr: number | null;
  tenant: string | null;
  deposits: number;
  milestones: Milestone[];
  /** What the window should have produced by now, layer by layer. Null where
   *  there is no goal, or no finished year to derive one of the lower layers
   *  from. */
  targets: Record<LayerKey, number | null>;
}

type Period = 'month' | 'ytd' | 'year' | 'custom';

/**
 * The windows the portfolio can be read over.
 *
 * Which of them are offered depends on the year: year to date is anchored to
 * today, so it means nothing in a year we are not in, and in December it is
 * the whole year anyway — two buttons for one set of months.
 */
function periodsFor(year: number, currentYear: number, elapsed: number): { id: Period; label: string }[] {
  if (year !== currentYear) {
    return [
      { id: 'month', label: 'This Month' },
      { id: 'year', label: 'Full Year' },
      { id: 'custom', label: 'Custom' },
    ];
  }
  const out: { id: Period; label: string }[] = [{ id: 'month', label: 'This Month' }];
  // Year to date covering all twelve months is the full year, said twice
  if (elapsed < 11) out.push({ id: 'ytd', label: 'YTD' });
  out.push({ id: 'year', label: 'Full Year' }, { id: 'custom', label: 'Custom' });
  return out;
}

/**
 * How a property's annual goal lands in each month.
 *
 * A goal spread evenly would call a January ahead and a July behind for reasons
 * that have nothing to do with how either was run, so it follows last year's
 * shape where there is one and falls back to even twelfths where there is not.
 */
function monthlyTargets(target: PortfolioEntry['target']): (number | null)[] {
  const annual = target.annualRevenue;
  if (annual == null || annual <= 0) return Array(12).fill(null);
  const prior = target.priorMonthlyRevenue;
  const priorTotal = prior?.reduce((s, v) => s + v, 0) ?? 0;
  if (!prior || priorTotal <= 0) return Array(12).fill(annual / 12);
  return prior.map(v => (v / priorTotal) * annual);
}

export default function PortfolioDashboard({ children }: { children?: React.ReactNode }) {
  const router = useRouter();
  const currentYear = new Date().getFullYear();
  const monthIdx = new Date().getMonth();
  /** The stretch of time the year stepper and the custom pickers may reach. */
  const firstYear = currentYear - 3;
  const lastYear = currentYear + 2;
  const today = new Date().getDate();
  /**
   * The year the portfolio is read over.
   *
   * Next year is already being booked, and the dashboard could only ever
   * show this one. The property pages gained a year stepper; this is the
   * same control over the roll-up, the chart and the table at once.
   */
  const [year, setYear] = useState(currentYear);
  /** Months of the viewed year that have closed. */
  const elapsed = year < currentYear ? 12 : year > currentYear ? 0 : monthIdx;
  /** The year on screen has not started: nothing in it is earned yet. */
  const ahead = year > currentYear;

  const [data, setData] = useState<{ currency: string; entries: PortfolioEntry[] } | null>(null);
  /** Last year, for the comparison beside each layer. Null until it arrives, or where there is none. */
  const [priorData, setPriorData] = useState<{ currency: string; entries: PortfolioEntry[] } | null>(null);
  const [periodChoice, setPeriod] = useState<Period>('ytd');
  // Which way of letting the table lists. The roll-up above it is the whole
  // portfolio whatever this is set to.
  const [onlyModel, setOnlyModel] = useState<PropertyModel | 'all'>('all');
  // Properties switched off in the legend. Absence means shown, so a unit
  // added later appears rather than having to be turned on.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [metric, setMetric] = useState<LayerKey>('grossRevenue');
  // Months, not days: every figure the portfolio reports is monthly, so a day
  // picker would imply a precision the statements do not have.
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [adding, setAdding] = useState(false);

  const periods = periodsFor(year, currentYear, elapsed);
  /**
   * The window actually in force.
   *
   * Year to date is offered only in the current year, and only while it is
   * not already the whole of it; a choice that is no longer offered falls
   * back to the full year rather than leaving nothing selected. Written out
   * of plain values so it stays a string the memos below can depend on.
   */
  const offersYtd = year === currentYear && elapsed < 11;
  const period: Period = periodChoice === 'ytd' && !offersYtd ? 'year' : periodChoice;

  /**
   * Move one end of the custom range, following it to another year if need be.
   *
   * The roll-up, the chart and the table are all one year wide — that is the
   * year the figures are loaded for — so a range cannot straddle two. Rather
   * than cap the pickers at the year on screen, which left the next year
   * unreachable from the one control people go to for it, a month in another
   * year moves the whole page to that year and opens the range out to meet it.
   */
  function moveCustomEnd(which: 'from' | 'to', value: string) {
    if (!value) {
      if (which === 'from') setCustomFrom('');
      else setCustomTo('');
      return;
    }
    const y = Math.min(lastYear, Math.max(firstYear, Number(value.slice(0, 4))));
    const picked = `${y}-${value.slice(5, 7)}`;
    if (y !== year) {
      setYear(y);
      setCustomFrom(which === 'from' ? picked : `${y}-01`);
      setCustomTo(which === 'to' ? picked : `${y}-12`);
      return;
    }
    if (which === 'from') setCustomFrom(picked);
    else setCustomTo(picked);
  }

  function stepYear(delta: number) {
    const next = Math.min(lastYear, Math.max(firstYear, year + delta));
    setYear(next);
    // Year to date means today, so it cannot survive the move
    if (next !== currentYear && periodChoice === 'ytd') setPeriod('year');
    // A range written in last year's months selects nothing in this one
    if (customFrom || customTo) {
      setCustomFrom(`${next}-01`);
      setCustomTo(`${next}-12`);
    }
  }

  useEffect(() => {
    fetch(`/api/portfolio?year=${year}`).then(r => r.json()).then(setData).catch(() => {});
    // The same year a twelvemonth back, so every figure on the page can say
    // whether it is growing and not only whether it is meeting its plan
    fetch(`/api/portfolio?year=${year - 1}`).then(r => r.json()).then(setPriorData).catch(() => setPriorData(null));
  }, [year]);

  const fmt = (() => {
    const currency = data?.currency ?? 'USD';
    return (n: number) =>
      new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
  })();

  /**
   * The months the window covers, as indexes into the year on screen.
   *
   * Not hand-memoized: the compiler does that for this component, and the
   * dependency list this needs — a derived window, a derived year, today —
   * is exactly the kind it refuses to preserve.
   */
  const monthsInWindow = ((): number[] => {
    // Derived inside, so the dependency list stays the handful of values
    // this really turns on
    const closed = year < currentYear ? 12 : year > currentYear ? 0 : monthIdx;
    if (period === 'month') return [year > currentYear ? 0 : year < currentYear ? 11 : monthIdx];
    if (period === 'ytd') return Array.from({ length: closed + 1 }, (_, i) => i);
    if (period === 'year') return Array.from({ length: 12 }, (_, i) => i);
    // A range the wrong way round selects nothing rather than silently
    // swapping its ends, which would report a window nobody asked for
    if (!customFrom || !customTo || customFrom > customTo) return [];
    return Array.from({ length: 12 }, (_, i) => i).filter(i => {
      const key = `${year}-${String(i + 1).padStart(2, '0')}`;
      return key >= customFrom && key <= customTo;
    });
  })();

  const rows: Row[] = (data?.entries ?? []).map(entry => {
    const months = monthsInWindow.map(i => entry.statement.months[i]).filter(Boolean);
    const sum = (pick: (m: typeof months[number]) => number) => months.reduce((s, m) => s + pick(m), 0);
    const nights = sum(m => m.totalNights);
    const gross = sum(m => m.grossRevenue);
    const targets = monthlyTargets(entry.target);

    // Only count target for months that have been lived: a full-year window
    // compared against a part-finished year would call every unit behind.
    let elapsedMonths = 0;
    const grossTarget = monthsInWindow.reduce((s, i) => {
      if (i < monthIdx) { elapsedMonths += 1; return s + (targets[i] ?? 0); }
      if (i === monthIdx) {
        const share = today / new Date(year, i + 1, 0).getDate();
        elapsedMonths += share;
        return s + (targets[i] ?? 0) * share;
      }
      return s;
    }, 0);
    const hasGoal = targets.some(t => t != null) && grossTarget > 0;

    // Each layer's plan for the whole year: the figure somebody set for it, or
    // the gross goal kept at last year's margins where nobody did.
    const annualPITI = entry.target.monthlyPITI * 12;
    const annual = resolvePlan(
      entry.target.plan ?? undefined,
      entry.target.annualRevenue,
      entry.target.priorMargins,
      annualPITI,
    );

    // The window's share of the year, as the gross goal sees it — seasonally
    // weighted, so a window of winter months is not held to a summer's worth
    // of the plan. The other layers take the same share, except that cash flow
    // subtracts the mortgage at the window's own length rather than scaling it
    // with revenue: the payment does not move with takings.
    const annualGrossTarget = targets.reduce<number>((s, t) => s + (t ?? 0), 0);
    const share = hasGoal && annualGrossTarget > 0 ? grossTarget / annualGrossTarget : 0;
    const scaled = (key: LayerKey) => {
      const v = annual[key].value;
      return hasGoal && v != null ? v * share : null;
    };
    const cashFlow = annual.netIncome.value;
    const layerTargets: Record<LayerKey, number | null> = {
      grossRevenue: hasGoal ? grossTarget : null,
      netRevenue: scaled('netRevenue'),
      operatingIncome: scaled('operatingIncome'),
      netIncome: hasGoal && cashFlow != null
        ? (cashFlow + annualPITI) * share - entry.target.monthlyPITI * elapsedMonths
        : null,
    };

    const leaseRevenue = sum(m => m.leaseRevenue);
    return {
      id: entry.property.id,
      name: entry.property.name,
      model: entry.property.model ?? 'str',
      grossRevenue: gross,
      netRevenue: sum(m => m.netRevenue),
      operatingIncome: sum(m => m.operatingIncome),
      netIncome: sum(m => m.netIncome),
      nights,
      leaseRevenue,
      occupancy: months.length ? months.reduce((s, m) => s + m.occupancyRate, 0) / months.length : 0,
      // Nights, not days: rent is not a nightly rate and must not be averaged
      // into one. A unit with both reports the rate its stays actually sold at.
      adr: nights > 0 ? (gross - leaseRevenue) / nights : null,
      tenant: entry.leases.tenant,
      deposits: entry.leases.deposits,
      milestones: entry.leases.milestones,
      targets: layerTargets,
    };
  });

  /**
   * Every lease date still ahead, across the units in view, soonest first.
   *
   * Only what has not happened: a notice date that has passed is not a thing
   * to do, and a tenancy that has already ended is reported by the unit
   * reading vacant rather than by a reminder about it.
   */
  const upcoming = (() => {
    const from = isoDate(new Date());
    return rows
      .flatMap(r => r.milestones
        .filter(m => m.date >= from)
        .map(m => ({ ...m, propertyId: r.id, propertyName: r.name })))
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);
  })();

  const totalsOf = (set: Row[]) => {
    const zero = () => ({ grossRevenue: 0, netRevenue: 0, operatingIncome: 0, netIncome: 0 });
    const actual: Record<LayerKey, number> = zero();
    // A layer's plan is the sum of the plans of the units that have one, and
    // it is measured against those same units' actuals — not against the
    // portfolio's. Comparing two properties' takings with one property's goal
    // is what made net revenue read 154% of plan: the figure was right, the
    // two sides of it were not the same portfolio.
    const plan: Record<LayerKey, number | null> = {
      grossRevenue: null, netRevenue: null, operatingIncome: null, netIncome: null,
    };
    const planActual: Record<LayerKey, number> = zero();
    const planned: Record<LayerKey, number> = zero();
    let nights = 0;
    for (const r of set) {
      nights += r.nights;
      for (const { key } of LAYERS) {
        actual[key] += r[key];
        const t = r.targets[key];
        if (t != null) {
          plan[key] = (plan[key] ?? 0) + t;
          planActual[key] += r[key];
          planned[key] += 1;
        }
      }
    }
    return { actual, plan, planActual, planned, nights, units: set.length };
  };

  /**
   * The portfolio, and the slice of it in view.
   *
   * These used to be one figure. With the filter on a single type the top of
   * the page reported that type, which is the same thing the section below it
   * reports -- two rows of identical numbers over different period pickers,
   * disagreeing only on their percentages. The top row is the portfolio now:
   * every unit, whatever the filter is set to.
   */
  /**
   * The window's months a year earlier, across the units in view.
   *
   * Only the four layers: a plan belongs to the year it was set for, so there
   * is nothing to pace last year against — what it offers is a baseline for
   * this year to have grown on.
   */
  const priorTotals: Record<LayerKey, number> | null = (() => {
    if (!priorData) return null;
    const ids = new Set(rows.map(r => r.id));
    const sum: Record<LayerKey, number> =
      { grossRevenue: 0, netRevenue: 0, operatingIncome: 0, netIncome: 0 };
    // A portfolio that did not exist a year ago is not down by everything
    let any = false;
    for (const e of priorData.entries) {
      if (!ids.has(e.property.id)) continue;
      for (const i of monthsInWindow) {
        const m = e.statement.months[i];
        if (!m) continue;
        if (m.grossRevenue !== 0 || m.totalNights !== 0 || m.leasedDays !== 0) any = true;
        for (const { key } of LAYERS) sum[key] += m[key] ?? 0;
      }
    }
    return any ? sum : null;
  })();

  const portfolio = totalsOf(rows);
  /**
   * The units the lower half of the page reports on — the chart and the table
   * both. The roll-up above them is the whole portfolio whatever this is set
   * to, which is what keeps the top of the page from echoing the bottom.
   */
  const inView = rowsForModel(rows, onlyModel).filter(r => !hidden.has(r.id));

  /**
   * One colour per property, fixed by its place in the portfolio rather than
   * by its place in the chart — so hiding a unit never repaints the others.
   */
  const allSeries: ChartSeries[] = rows.map((r, i) => ({ key: r.id, label: r.name, color: seriesColor(i) }));
  const series = allSeries.filter(s => inView.some(r => r.id === s.key));

  /**
   * The year by month, each bar split by property.
   *
   * Built from the months themselves rather than from the window totals, so
   * the chart reads the whole year while the tiles above report the period
   * picked for them.
   */
  const chartData: MonthDatum[] = (() => {
    const entries = (data?.entries ?? []).filter(e => inView.some(r => r.id === e.property.id));
    const plans = entries.map(e => {
      const annualPITI = e.target.monthlyPITI * 12;
      const resolved = resolvePlan(
        e.target.plan ?? undefined, e.target.annualRevenue, e.target.priorMargins, annualPITI,
      );
      return monthlyPlan(metric, resolved[metric].value, e.target.priorMonthlyRevenue, e.target.monthlyPITI);
    });

    return Array.from({ length: 12 }, (_, i) => {
      const parts: Record<string, number> = {};
      let actual = 0;
      for (const e of entries) {
        const v = e.statement.months[i]?.[metric] ?? 0;
        parts[e.property.id] = v;
        actual += v;
      }
      // A property with no plan contributes its actual but nothing to the
      // line, which would otherwise dip by exactly that unit every month
      const planned = plans.map(p => p[i]).filter((v): v is number => v != null);
      // The same month last year, across the same units
      const priorEntries = (priorData?.entries ?? []).filter(e => inView.some(r => r.id === e.property.id));
      const prior = priorEntries.length
        ? priorEntries.reduce((t, e) => t + (e.statement.months[i]?.[metric] ?? 0), 0)
        : null;
      return {
        name: MONTHS[i],
        actual,
        target: planned.length ? planned.reduce((s, v) => s + v, 0) : null,
        isCurrent: i === monthIdx,
        isForecast: i >= monthIdx,
        parts,
        prior,
      };
    });
  })();

  // Worst cash flow first. An average hides the one unit losing money, and the
  // whole point of a portfolio view is that it cannot. Cash flow is the bottom
  // of the four layers, so ordering by anything above it only reshuffles units
  // that are already ranked by the figure that decides whether to keep them.
  const sorted: Row[] = [...inView].sort((a, b) => a.netIncome - b.netIncome);

  if (!data) {
    return <div className="py-12 text-center text-sm text-slate-400">Loading…</div>;
  }

  const live = rows.length;
  const models = new Set(rows.map(r => r.model));
  const mixed = models.size > 1;
  const periodLabel = period === 'month' ? `${MONTHS_LONG[monthIdx]} ${year}`
    : period === 'ytd' ? `Jan – ${MONTHS_LONG[monthIdx].slice(0, 3)} ${year}`
    : period === 'year' ? `${year}`
    : monthsInWindow.length
      ? `${MONTHS[monthsInWindow[0]]} – ${MONTHS[monthsInWindow[monthsInWindow.length - 1]]} ${year}`
      : 'pick a range';

  /**
   * Each layer's share of the gross target.
   *
   * Only gross revenue has a target of its own, so the others are measured
   * against the same plan scaled by the margin they have actually run at. That
   * is honest about what it is — a derived mark, not a figure anyone set — and
   * it is the only way to pace four layers from one goal.
   */
  function layerPacing(key: LayerKey, from: ReturnType<typeof totalsOf> = portfolio) {
    const target = from.plan[key];
    // The planned units' own figures, so both sides cover the same properties
    const actual = from.planActual[key];
    if (target == null) {
      return { pct: null, target: null, status: pacingStatus(null), partial: null };
    }
    const variance = actual - target;
    const variancePct = target !== 0 ? (variance / Math.abs(target)) * 100 : null;
    return {
      pct: planShare(actual, target),
      target,
      status: pacingStatus(variancePct),
      // Said out loud when the plan covers only some of the portfolio
      partial: from.planned[key] < from.units ? `${from.planned[key]} of ${from.units}` : null,
    };
  }

  return (
    <div className="max-w-6xl mx-auto">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-start justify-between gap-3 mb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            {live > 1 ? 'Portfolio' : rows[0]?.name ?? 'Portfolio'}
          </h1>
          {/* With one unit the roll-up below is hidden, so there is no window
              for this to describe — the property's own dashboard carries its
              period filter. */}
          {live > 1 && (
            <p className="text-slate-500 text-sm mt-1">
              {live} properties · {periodLabel}
            </p>
          )}
        </div>
        {/* Adding a property belongs with the list of them, not up here
            beside the window the figures are read over — but with one
            property there is no list, so the button has nowhere else to be. */}
        {live === 1 && (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 bg-white transition-colors"
          >
            <Plus className="w-3 h-3" /> Add property
          </button>
        )}
        {live > 1 && (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {/* Which year, before which window of it */}
            <div className="flex items-center gap-1 mr-1 pr-2 border-r border-slate-200">
              <button
                onClick={() => stepYear(-1)}
                aria-label="Previous year"
                className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                ‹
              </button>
              <span className={`text-xs font-semibold tabular-nums w-10 text-center ${
                year === currentYear ? 'text-slate-700' : 'text-emerald-700'
              }`}>
                {year}
              </span>
              <button
                onClick={() => stepYear(1)}
                aria-label="Next year"
                className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                ›
              </button>
            </div>
            {periods.map(p => (
              <button
                key={p.id}
                onClick={() => {
                  setPeriod(p.id);
                  // Opening Custom on an empty range would zero every tile, so
                  // it starts where YTD left off and is narrowed from there
                  if (p.id === 'custom') {
                    // Always inside the year on screen: that is the year the
                    // figures are loaded for, and a range outside it would
                    // select months that are not there
                    setCustomFrom(`${year}-01`);
                    setCustomTo(`${year}-${String(ahead ? 12 : year < currentYear ? 12 : monthIdx + 1).padStart(2, '0')}`);
                  }
                }}
                aria-pressed={period === p.id}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  period === p.id
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-200 text-slate-600 hover:border-emerald-300 bg-white'
                }`}
              >
                {p.label}
              </button>
            ))}
            {period === 'custom' && (
              <div className="flex items-center gap-2 w-full justify-end mt-1">
                <input
                  type="month" value={customFrom} onChange={e => moveCustomEnd('from', e.target.value)}
                  min={`${firstYear}-01`} max={`${lastYear}-12`}
                  className="text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
                  aria-label="From month"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="month" value={customTo} onChange={e => moveCustomEnd('to', e.target.value)}
                  min={`${firstYear}-01`} max={`${lastYear}-12`}
                  className="text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
                  aria-label="To month"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* A new unit becomes the one in view, so the whole app — its dashboard,
          its settings, its leases — is already pointed at it */}
      {adding && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm px-5 py-4 mb-6 max-w-md">
          <p className="text-xs uppercase tracking-wide text-slate-900 font-semibold mb-3">Add a property</p>
          <AddPropertyForm
            onCancel={() => setAdding(false)}
            onDone={(_id, model) => {
              window.location.href = model === 'ltr' ? '/leases' : '/';
            }}
          />
        </div>
      )}

      {/* ── The four layers, rolled up across every unit ──
          Only with more than one unit. With a single property this said exactly
          what the property's own Financial Performance tiles say below, over a
          second period filter of its own. */}
      {live > 1 && (
      <>
      <p className="text-[11px] uppercase tracking-wide text-slate-400 font-semibold mb-2">
        Portfolio · all {live} properties
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {LAYERS.map(layer => {
          const pacing = layerPacing(layer.key, portfolio);
          const { pct, target, partial } = pacing;
          // A year nobody has lived yet holds what is sold for it, not a
          // verdict on how it went
          const status = ahead ? { label: 'On the books', color: 'text-slate-400' } : pacing.status;
          const value = portfolio.actual[layer.key];
          const cardYoy = yoyChange(value, priorTotals?.[layer.key] ?? null);
          const on = metric === layer.key;
          return (
            // These are the chart's filter. A second row of buttons under the
            // chart saying the same four words was the same control twice.
            <button
              key={layer.key}
              onClick={() => setMetric(layer.key)}
              aria-pressed={on}
              // The border stays one pixel in every state, so selecting a card
              // cannot nudge the row; the selected one is marked by colour, a
              // ring and a wash of its own layer's hue, none of which takes up
              // space.
              className={`text-left bg-white border rounded-xl px-4 py-4 transition-all duration-150
                focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50
                ${on
                  ? 'border-emerald-500 ring-1 ring-emerald-500/20 shadow-md'
                  : 'border-emerald-200 shadow-sm hover:border-emerald-400 hover:shadow-md'}`}
              style={on
                ? { backgroundImage: `linear-gradient(180deg, ${layer.color}26 0%, ${layer.color}00 100%)` }
                : undefined}
            >
              <p className="text-[11px] text-slate-400 uppercase tracking-wide font-semibold flex items-center gap-1">
                {layer.label}
                <InfoTip label={`What ${layer.label} means`}>{layer.tip}</InfoTip>
              </p>
              <div className="flex items-center justify-between gap-3 mt-1.5">
                <div className="min-w-0">
                  <p className={`text-xl font-bold leading-tight ${value < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                    {fmt(value)}
                  </p>
                  {/* The plan itself, not the gap to it. A gap is a number
                      with nothing to measure it against: "+$7,586 vs plan"
                      says nothing about whether the plan was $8,000 or
                      $80,000. */}
                  <p className={`text-[11px] truncate mt-0.5 ${target == null ? 'text-slate-400' : status.color}`}>
                    {target == null ? 'no plan set' : `of ${fmt(target)} plan`}
                    {partial && <span className="text-slate-400"> · {partial} planned</span>}
                  </p>
                  {/* The same window a year earlier. The plan says whether the
                      portfolio met what was asked of it; this says whether it
                      is growing, which a plan set low cannot. */}
                  {cardYoy && (
                    <p
                      className={`text-[11px] truncate ${cardYoy.color}`}
                      title={`${fmt(priorTotals?.[layer.key] ?? 0)} over the same months in ${year - 1}`}
                    >
                      {cardYoy.label}
                    </p>
                  )}
                </div>
                <PacingRing
                  pct={pct}
                  color={status.color === 'text-emerald-600' ? '#10b981' : '#f43f5e'}
                  label={`${layer.label}: ${pct == null ? 'no plan' : `${Math.round(pct)}% of plan`}`}
                />
              </div>
            </button>
          );
        })}
      </div>
      </>
      )}

      {/* ── The year, month by month ──
          The dashboard is the portfolio, so this is the portfolio's year:
          one bar per month, split by the property it came from. Colour is
          identity here, which is why the plan is a line rather than a colour
          — a stack cannot be green for one unit and red for another. */}
      {live > 1 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm mb-6 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-xs uppercase tracking-wide text-slate-900 font-semibold">
              {LAYERS.find(l => l.key === metric)?.label} · {year}
            </span>
            <span className="text-[11px] text-slate-400">pick a card above to change this</span>
          </div>

          <div className="px-5 pt-4">
            {/* One control for the whole lower half of the page: the chart
                and the table below it both report what is selected here.
                The legend is the filter — a separate list of checkboxes
                beside a legend saying the same names is two controls for
                one job. */}
            <div className="flex flex-wrap items-center gap-1.5 mb-4">
              {mixed && ([
                { id: 'all' as const, label: 'All' },
                { id: 'str' as const, label: 'Short-term' },
                { id: 'ltr' as const, label: 'Long-term' },
              ]).map(opt => (
                <button
                  key={opt.id}
                  onClick={() => { setOnlyModel(opt.id); setHidden(new Set()); }}
                  aria-pressed={onlyModel === opt.id}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    onlyModel === opt.id
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 text-slate-500 hover:border-slate-300'
                  }`}
                >
                  {opt.label}
                  <span className="ml-1.5 opacity-60">{rowsForModel(rows, opt.id).length}</span>
                </button>
              ))}
              {mixed && <span className="w-px h-4 bg-slate-200 mx-1" />}
              {allSeries
                .filter(s => rowsForModel(rows, onlyModel).some(r => r.id === s.key))
                .map(s => {
                  const on = !hidden.has(s.key);
                  return (
                    <button
                      key={s.key}
                      onClick={() => setHidden(prev => {
                        const next = new Set(prev);
                        if (next.has(s.key)) next.delete(s.key); else next.add(s.key);
                        return next;
                      })}
                      aria-pressed={on}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        on ? 'border-slate-200 text-slate-700' : 'border-slate-100 text-slate-300'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ background: on ? s.color : '#e2e8f0' }}
                      />
                      {s.label}
                    </button>
                  );
                })}
            </div>

            {series.length === 0 ? (
              <p className="text-sm text-slate-400 py-12 text-center">Nothing selected.</p>
            ) : (
              <YearMonthChart
                data={chartData}
                series={series}
                fmt={fmt}
                selectedIndex={null}
                onSelect={() => {}}
                actualLabel={LAYERS.find(l => l.key === metric)?.label ?? 'Total'}
                pendingNote="No plan for this month"
              />
            )}
            <p className="text-[11px] text-slate-400 pb-4 pt-2">
              Dashed line is the plan{priorTotals ? `, the grey line is ${year - 1}` : ''}. Months from {MONTHS[monthIdx]} on are what is on the books, not what has been earned.
            </p>
          </div>
        </div>
      )}

      {/* ── What is coming on the tenancies ──
          A short-term unit has no leases, so it contributes no dates and this
          disappears by itself rather than by a rule about models. */}
      {upcoming.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm mb-6 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
            <span className="text-xs uppercase tracking-wide text-slate-900 font-semibold">Coming up</span>
            <InfoTip label="What these dates are">
              Amber is a deadline to give or receive notice, which can still be acted on. Red is a tenancy
              ending and a unit standing empty unless it is re-let.
            </InfoTip>
          </div>
          <ul className="divide-y divide-slate-50">
            {upcoming.map(m => (
              <li key={`${m.propertyId}-${m.kind}-${m.date}`} className="flex items-center gap-3 px-5 py-2.5">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${m.kind === 'notice' ? 'bg-amber-500' : 'bg-red-500'}`} />
                <span className="text-sm text-slate-700 min-w-0 truncate">
                  {m.kind === 'notice' ? 'Notice due' : 'Tenancy ends'} · {m.tenant}
                </span>
                <span className="text-xs text-slate-400 truncate">{m.propertyName}</span>
                <span className="ml-auto text-xs text-slate-500 shrink-0">
                  {m.date}
                  {m.contractedEnd && (
                    <span className="text-slate-400"> · early, written to {m.contractedEnd}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ── The properties ── */}
      {live > 1 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-xs uppercase tracking-wide text-slate-900 font-semibold">Properties</span>
            <span className="text-[11px] text-slate-400 flex items-center gap-1">
              worst cash flow first
              <InfoTip label="Why the order">
                Sorted by cash flow, lowest first, so the unit losing money is the one you see. A portfolio
                average will always hide it otherwise.
              </InfoTip>
            </span>
            <span className="text-[11px] text-slate-400 ml-auto">
              {inView.length === live ? 'all properties' : `${inView.length} of ${live}`}
            </span>
            <button
              onClick={() => setAdding(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 bg-white transition-colors"
            >
              <Plus className="w-3 h-3" /> Add property
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left text-xs">
                  <th className="px-5 py-2.5 font-medium">Property</th>
                  <th className="px-3 py-2.5 font-medium">In it</th>
                  <th className="px-3 py-2.5 font-medium text-right">Gross</th>
                  <th className="px-3 py-2.5 font-medium text-right">Net Revenue</th>
                  <th className="px-3 py-2.5 font-medium text-right">NOI</th>
                  <th className="px-3 py-2.5 font-medium text-right">Cash Flow</th>
                  <th className="px-3 py-2.5 font-medium text-right">Occupancy</th>
                  <th className="px-3 py-2.5 font-medium text-right">ADR</th>
                  <th className="px-5 py-2.5 font-medium text-right" />
                </tr>
              </thead>
              <tbody>
                {sorted.map(r => (
                  <tr
                    key={r.id}
                    onClick={() => router.push(`/properties/${r.id}`)}
                    className="border-b border-slate-50 cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-5 py-3 font-medium text-slate-800">
                      <span className="flex items-center gap-2">
                        <Building2 className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        <span className="truncate">{r.name}</span>
                        {r.model === 'ltr' && (
                          <span className="text-[9px] uppercase tracking-wide text-slate-400 border border-slate-200 rounded px-1 shrink-0">
                            LTR
                          </span>
                        )}
                      </span>
                    </td>
                    {/* Who is in it: the tenant on a long let, the nights sold
                        on a short one. Both answer the same question. */}
                    <td className="px-3 py-3 text-slate-600">
                      {r.model === 'ltr'
                        ? (r.tenant ?? <span className="text-amber-700">Vacant</span>)
                        : <span className="text-slate-400">{r.nights} night{r.nights === 1 ? '' : 's'}</span>}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-700">{fmt(r.grossRevenue)}</td>
                    <td className="px-3 py-3 text-right text-slate-700">{fmt(r.netRevenue)}</td>
                    <td className="px-3 py-3 text-right text-slate-700">{fmt(r.operatingIncome)}</td>
                    <td className={`px-3 py-3 text-right font-semibold ${r.netIncome < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                      {fmt(r.netIncome)}
                    </td>
                    <td className="px-3 py-3 text-right text-slate-600">{r.occupancy.toFixed(1)}%</td>
                    {/* A lease sells no nights, so there is no rate to show */}
                    <td className="px-3 py-3 text-right text-slate-600">{r.adr != null ? fmt(r.adr) : '—'}</td>
                    <td className="px-5 py-3 text-right">
                      {/* A real link, so the row can be opened in its own tab
                          and reads as navigation to a screen reader */}
                      <Link
                        href={`/properties/${r.id}`}
                        onClick={(e: React.MouseEvent) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-emerald-700 whitespace-nowrap"
                      >
                        Open <ArrowRight className="w-3 h-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* With a single property there is no portfolio to speak of and no
          table above, so its own dashboard is the page. With more than one,
          the dashboard IS the portfolio and a unit is read on its own page. */}
      {live === 1 && <div className="mt-6">{children}</div>}
    </div>
  );
}
