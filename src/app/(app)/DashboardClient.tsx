'use client';
import { useEffect, useRef, useState } from 'react';
import { AnnualStatement, Lease, MonthlyStatement, Settings, Platform } from '@/types';
import StatCard from '@/components/StatCard';
import { TrendingUp, X, Pencil, CalendarDays } from 'lucide-react';
import { format } from 'date-fns';
import { pacingStatus, paceStatus, planShare, yoyChange, yoyPoints } from '@/lib/pacing';
import InfoTip from '@/components/InfoTip';
import PacingRing from '@/components/PacingRing';
import PropertySetup from '@/components/PropertySetup';
import OccupancyCalendar from '@/components/OccupancyCalendar';
import { monthCalendar, vacancyAcross } from '@/lib/calendar';
import MonthStepper from '@/components/MonthStepper';
import { MonthProgressChart, ProgressPoint } from '@/components/DayCharts';
import { YearMonthChart, MonthDatum, ChartMilestone } from '@/components/YearMonthChart';
import { effectiveEnd } from '@/lib/lease';
import { daysBetween } from '@/lib/pickup';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The windows a year can be read over.
 *
 * `ytd` and `ttm` are both anchored to today, so neither means anything in a
 * year we are not in; `year` is the whole of whichever year is on screen and
 * is what a year ahead or behind is read over.
 */
type Period = 'month' | 'ttm' | 'ytd' | 'year' | 'custom';

/**
 * How far the page ranges either side of today, in years.
 *
 * Back far enough to hold the history a property carries, forward far enough
 * for next year's calendar and the one after it. One pair of numbers for the
 * month stepper, the year stepper and the custom pickers, so no two of them
 * can offer a different stretch of time.
 */
const FIRST_YEAR_OFFSET = -3;
const LAST_YEAR_OFFSET = 2;
const MONTHS_LONG = ['January','February','March','April','May','June','July','August','September','October','November','December'];

/**
 * The four layers of the money, outermost first.
 *
 * Gross revenue and cash flow used to be two sections, each with its own tile
 * row and its own chart — and the charts were the same chart on different
 * money, so comparing the two meant holding one in your head while scrolling to
 * the other. Here each layer is a tile, and the tile is the filter that puts its
 * own layer on the single chart below.
 */
const METRICS = [
  {
    key: 'grossRevenue',
    label: 'Gross Revenue',
    color: '#10b981',
    tip: 'Everything guests paid, before any deduction.',
    // Revenue carries dates, so a part-finished period can be judged against
    // the share of its plan that should have landed by now. The layers below
    // cannot: a month's operating expenses and mortgage payment land whole
    // while its revenue is still arriving, so they are judged on closed months.
    breakeven: false,
  },
  {
    key: 'netRevenue',
    label: 'Net Revenue',
    color: '#0ea5e9',
    tip: 'Gross revenue after platform fees, platform-remitted tax and guest refunds.',
    breakeven: false,
  },
  {
    key: 'operatingIncome',
    label: 'Net Operating Income',
    color: '#8b5cf6',
    tip: 'Net revenue less operating expenses, including the property tax and insurance paid inside the mortgage — what the property earns before anything goes to a lender. Capital spend is excluded.',
    breakeven: true,
  },
  {
    key: 'netIncome',
    label: 'Cash Flow',
    color: '#6366f1',
    tip: 'What is left after every cost including the whole mortgage payment. Net income is higher by the principal repaid, which builds equity rather than being spent.',
    breakeven: true,
  },
] as const;

type MetricKey = typeof METRICS[number]['key'];

/**
 * A month as a running total, opening at `start` and moving by each day's
 * figure. Solid up to today and dashed beyond, with the changeover day in both
 * series so the two lines meet rather than leaving a gap.
 *
 * Module level rather than inline: a running accumulator reassigned during a
 * component's render is exactly what the React compiler refuses.
 */
function runningFrom(
  start: number, byDay: number[], todayDay: number, grossByDay?: number[],
): ProgressPoint[] {
  let running = start;
  let gross = 0;
  return byDay.map((v, i) => {
    running += v;
    gross += grossByDay?.[i] ?? 0;
    const day = i + 1;
    const value = Math.round(running);
    return {
      day: String(day),
      earned: day <= todayDay ? value : null,
      booked: day >= todayDay ? value : null,
      today: Math.round(v),
      gross: grossByDay ? Math.round(gross) : null,
      isFuture: day > todayDay,
    };
  });
}

/**
 * What stands between gross revenue and each layer below it, outermost first.
 *
 * One list, so the stripes in the chart and the bar beneath it name the same
 * costs in the same colours. A deduction applies to the layer it is listed
 * against and to every layer below that one.
 */
const DEDUCTIONS = [
  {
    label: 'Platform fees & tax', color: '#cbd5e1', from: 'netRevenue',
    // Fees arrive with the booking that caused them, so they ride in the daily
    // steps. Everything below is a monthly figure with no day attached, which
    // is why it lands whole at the start of the month and draws as a stripe.
    dated: true,
    pick: (m: PnLData) => m.platformFees + m.fastPayFees + m.taxRemitted,
  },
  { label: 'Guest refunds', color: '#94a3b8', from: 'netRevenue', dated: false, pick: (m: PnLData) => m.refunds },
  { label: 'Operating expenses', color: '#64748b', from: 'operatingIncome', dated: false, pick: (m: PnLData) => m.totalOperatingExpenses },
  { label: 'Mortgage', color: '#475569', from: 'netIncome', dated: false, pick: (m: PnLData) => m.piti },
] as const;

/** Layers run outermost to innermost, so a deduction applies from its own layer down. */
const LAYER_ORDER = METRICS.map(m => m.key) as MetricKey[];
const deductedFrom = (from: MetricKey, metric: MetricKey) =>
  LAYER_ORDER.indexOf(metric) >= LAYER_ORDER.indexOf(from);

function PlatformTable({
  byPlatform, totalRevenue, fmt,
}: {
  byPlatform: AnnualStatement['byPlatform'] | MonthlyStatement['byPlatform'];
  totalRevenue: number;
  fmt: (n: number) => string;
}) {
  const rows = Object.entries(byPlatform)
    .filter(([, v]) => v.income > 0)
    .sort(([, a], [, b]) => b.income - a.income) as [Platform, { income: number; nights: number; bookings: number }][];
  if (!rows.length) return null;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-slate-500 border-b border-slate-100">
          <th className="pb-2 font-medium">Platform</th>
          <th className="pb-2 font-medium text-right">Bookings</th>
          <th className="pb-2 font-medium text-right">Nights</th>
          <th className="pb-2 font-medium text-right">Gross Revenue</th>
          <th className="pb-2 font-medium text-right">% of Total</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([platform, data]) => (
          <tr key={platform} className="border-b border-slate-50">
            <td className="py-2 capitalize font-medium">{platform === 'booking' ? 'Booking.com' : platform}</td>
            <td className="py-2 text-right text-slate-600">{data.bookings}</td>
            <td className="py-2 text-right text-slate-600">{data.nights}</td>
            <td className="py-2 text-right font-semibold text-slate-800">{fmt(data.income)}</td>
            <td className="py-2 text-right text-slate-500">
              {totalRevenue > 0 ? ((data.income / totalRevenue) * 100).toFixed(1) : 0}%
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type PnLData = Pick<MonthlyStatement,
  'grossRevenue' | 'leaseRevenue' | 'platformFees' | 'fastPayFees' | 'taxRemitted' | 'refunds' | 'netRevenue'
  | 'ownerTaxes' | 'totalOperatingExpenses' | 'operatingIncome' | 'piti'
  | 'mortgageInterest' | 'mortgagePrincipal' | 'mortgageTaxesInsurance' | 'netProfit' | 'netIncome'>;

// Green = on/above target · Amber = missing by ≤25 · Red = missing by >25
// missMagnitude: absolute pct or pts below target (pass null → defaults to red)
// `strong` picks the darker shade; it used to add a tinted pill behind the text.
function perfColor(variance: number, missMagnitude: number | null, strong: boolean): string {
  if (variance >= 0) return strong ? 'text-emerald-700' : 'text-emerald-600';
  const miss = missMagnitude ?? Infinity;
  if (miss <= 25) return strong ? 'text-amber-700' : 'text-amber-600';
  return strong ? 'text-red-600' : 'text-red-500';
}

function PnLTable({ m, fmt }: { m: PnLData; fmt: (n: number) => string }) {
  // Operating expenses minus the owner-remitted taxes shown separately above the total
  const otherOpEx = m.totalOperatingExpenses - m.ownerTaxes;
  const rows: { label: string; value: number; indent?: boolean; negative?: boolean; bold?: boolean; separator?: boolean; accent?: boolean }[] = [
    { label: 'Gross Revenue', value: m.grossRevenue },
    // Rent is part of what came in, not a deduction from it — so it reads as a
    // source alongside the platforms rather than as a cost
    ...(m.leaseRevenue > 0 ? [{ label: 'Rent', value: m.leaseRevenue, indent: true }] : []),
    ...(m.platformFees > 0 ? [{ label: 'Platform Fees', value: m.platformFees, indent: true, negative: true }] : []),
    ...(m.fastPayFees > 0 ? [{ label: 'Fast Pay Fees', value: m.fastPayFees, indent: true, negative: true }] : []),
    ...(m.taxRemitted > 0 ? [{ label: 'Tax Retained by Platform', value: m.taxRemitted, indent: true, negative: true }] : []),
    ...(m.refunds > 0 ? [{ label: 'Guest Refunds', value: m.refunds, indent: true, negative: true }] : []),
    { label: 'Net Revenue', value: m.netRevenue, bold: true, separator: true },
    ...(m.ownerTaxes > 0 ? [{ label: 'State & Local Taxes (Owner Remits)', value: m.ownerTaxes, indent: true, negative: true }] : []),
    ...(otherOpEx > 0 ? [{ label: 'Other Operating Expenses', value: otherOpEx, indent: true, negative: true }] : []),
    { label: 'Operating Income', value: m.operatingIncome, bold: true, separator: true, accent: true },
    // Interest and escrow are costs; the principal below is equity, so it sits
    // under net income rather than inside it — as on the Income Statement
    ...(m.mortgageInterest > 0 ? [{ label: 'Mortgage Interest', value: m.mortgageInterest, negative: true, indent: true }] : []),
    ...(m.mortgageTaxesInsurance > 0 ? [{ label: 'Taxes, Insurance & Escrow', value: m.mortgageTaxesInsurance, negative: true, indent: true }] : []),
    ...(m.piti > 0 && m.mortgageInterest === 0 && m.mortgageTaxesInsurance === 0
      ? [{ label: 'PITI', value: m.piti, negative: true, indent: true }] : []),
    { label: 'Net Income', value: m.netProfit, bold: true, separator: true, accent: true },
    ...(m.mortgagePrincipal > 0 ? [{ label: 'Principal Repaid (equity built)', value: m.mortgagePrincipal, negative: true, indent: true }] : []),
    ...(m.mortgagePrincipal > 0
      ? [{ label: 'Cash Flow', value: m.netIncome, bold: true, separator: true, accent: true }] : []),
  ];

  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className={`${r.separator ? 'border-t-2 border-slate-200' : 'border-t border-slate-50'} ${r.bold ? 'font-semibold' : ''}`}>
            <td className={`py-2 text-slate-700 ${r.indent ? 'pl-6 text-slate-500 text-xs' : ''}`}>{r.label}</td>
            {/* Only the accented rows — operating and net income — are a verdict.
                Deductions are set in slate and already read as deductions from the
                parentheses; red on every one of them made routine costs look like
                losses. */}
            <td className={`py-2 text-right text-sm ${
              r.accent ? (r.value >= 0 ? 'text-emerald-700' : 'text-red-600') :
              r.negative ? 'text-slate-500' :
              r.bold ? 'text-slate-800' : 'text-slate-600'
            }`}>
              {(r.negative && r.value > 0) ? `(${fmt(r.value)})` : fmt(r.value)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MonthPnL({ m, fmt }: { m: MonthlyStatement; fmt: (n: number) => string }) {
  return <PnLTable m={m} fmt={fmt} />;
}


/**
 * One property's year.
 *
 * `propertyId` names the unit this is reporting on. Without one it reports
 * whichever property the account is set to, which is how the single-property
 * dashboard has always worked; with one, every call it makes carries the id, so
 * a property's own page can show its figures without first switching the whole
 * app over to it.
 */
export default function DashboardClient({ propertyId }: { propertyId?: string } = {}) {
  /** Scopes a call to this property, where one was named. */
  const scoped = (path: string) =>
    propertyId ? `${path}${path.includes('?') ? '&' : '?'}property=${encodeURIComponent(propertyId)}` : path;
  /**
   * Every year the page has loaded, by year.
   *
   * This used to be two states — the viewed year and the one before it — and
   * everything that needed a month resolved it positionally. That capped the
   * custom range at those two years: sitting in 2026 you could not ask for
   * March 2027, because there was nowhere to put 2027's months. A map takes
   * any year the page asks for, and the two names below keep reading the way
   * they always did.
   *
   * Keyed by property as well as year, because the same component serves
   * whichever property its route names: when that changes under it, the year
   * it wants simply is not in the map yet and nothing of the old unit's is
   * read while the new one loads.
   */
  const [statements, setStatements] = useState<Record<string, AnnualStatement>>({});
  const [settings, setSettings] = useState<Settings | null>(null);
  const [leases, setLeases] = useState<Lease[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null); // 0-indexed
  // Which span the revenue tile reports on. Months, not days — targets are
  // distributed monthly.
  // Trailing twelve months by default: a single month is too short to read a
  // trend from and a year to date keeps resetting every January, shrinking to
  // one month just as the comparison gets interesting. Twelve whole months
  // ending with this one is the same width all year round.
  const [periodChoice, setPeriod] = useState<Period>('ttm');
  // Which layer of the money the chart reports. The tiles above it are the filter.
  const [metric, setMetric] = useState<MetricKey>('grossRevenue');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('');
  const [editingSeasonality, setEditingSeasonality] = useState(false);
  const [seasonalityInputs, setSeasonalityInputs] = useState<string[]>(Array(12).fill(''));
  const [editingOccTarget, setEditingOccTarget] = useState(false);
  const [occTargetInput, setOccTargetInput] = useState('');
  const [editingAdrTarget, setEditingAdrTarget] = useState(false);
  const [adrTargetInput, setAdrTargetInput] = useState('');

  const seasonalityInputsRef = useRef(seasonalityInputs);
  seasonalityInputsRef.current = seasonalityInputs;
  const seasonalitySaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthIdx = now.getMonth();
  /** The stretch of time every picker on the page may reach. */
  const firstYear = currentYear + FIRST_YEAR_OFFSET;
  const lastYear = currentYear + LAST_YEAR_OFFSET;
  /**
   * The year on screen, which is not always the year it is.
   *
   * Next year's calendar already holds bookings, and until now there was no
   * way to look at them: every figure on the page was built for the current
   * year and the month stepper stopped at its December. `currentYear` and
   * `currentMonthIdx` stay what they were — today — because the pacing
   * machinery is built on them; `year` is the window being reported.
   */
  const [year, setYear] = useState(currentYear);
  /**
   * Months of the viewed year that have closed.
   *
   * A year behind us is wholly closed, a year ahead of us wholly open, and
   * the one we are in is closed as far as today. Everything that asks "how
   * far through this year are we" asks this rather than today's month, which
   * only answers for the current year.
   */
  const elapsed = year < currentYear ? 12 : year > currentYear ? 0 : currentMonthIdx;
  /** The year on screen has not started: everything in it is booked, not earned. */
  const ahead = year > currentYear;

  const yearKey = (y: number) => `${propertyId ?? ''}:${y}`;
  /** The viewed year, and the one before it, as the page has always read them. */
  const statement = statements[yearKey(year)] ?? null;
  const prevStatement = statements[yearKey(year - 1)] ?? null;

  /**
   * Move a year, keeping the window sensible.
   *
   * Year to date and the trailing twelve months mean today, so stepping off
   * the current year lands on the whole of the one arrived at; stepping back
   * onto it restores the trailing year, which is what the page opens on.
   */
  function stepYear(delta: number) {
    const next = Math.min(lastYear, Math.max(firstYear, year + delta));
    setYear(next);
    if (next !== currentYear && (period === 'ytd' || period === 'ttm')) setPeriod('year');
    if (next === currentYear && period === 'year') setPeriod('ttm');
    // January of a year nobody has lived yet beats whatever month today is
    if (next > currentYear) setViewMonthIdx(0);
    else if (next < currentYear) setViewMonthIdx(11);
    else setViewMonthIdx(currentMonthIdx);
  }
  /**
   * The month on screen, which is not always the month it is.
   *
   * `currentMonthIdx` stays what it has always been — today — because the
   * pacing machinery is built on it: which months have closed, how much of the
   * current one has elapsed, where actuals stop and forecast begins. Only the
   * window being displayed moves, so stepping back to October reports October
   * while still knowing October is closed and November is not.
   */
  const [viewMonthIdx, setViewMonthIdx] = useState(now.getMonth());

  /**
   * Years the custom range reaches, clamped to what the page will load.
   *
   * The pickers are bounded to the same years, so this only ever has to catch
   * a value typed in by hand.
   */
  const customYears: number[] = [];
  if (customFrom && customTo && customFrom <= customTo) {
    const from = Math.max(firstYear, Number(customFrom.slice(0, 4)));
    const to = Math.min(lastYear, Number(customTo.slice(0, 4)));
    for (let y = from; y <= to; y++) customYears.push(y);
  }
  /**
   * Every year the page needs loaded, as a stable string.
   *
   * The viewed year and the one before it are always wanted — the trailing
   * twelve months reach back into it and so does every prior-year comparison —
   * plus whatever a custom range spans. Sorted and deduped so the fetch below
   * only runs again when the set itself changes.
   */
  const yearsKey = [...new Set(
    // The year before each one the window touches as well as the year itself:
    // every figure on the page is read against the same months a year earlier.
    [year, ...customYears].flatMap(y => [y - 1, y]),
  )].sort((a, b) => a - b).join(',');

  useEffect(() => {
    for (const y of yearsKey.split(',').map(Number)) {
      fetch(scoped('/api/income-statement?year=' + y))
        .then(r => r.json())
        .then(d => {
          if (d.statement) setStatements(prev => ({ ...prev, [yearKey(y)]: d.statement }));
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, yearsKey]);

  // Neither of these is a year's worth of anything, so they load once
  useEffect(() => {
    fetch(scoped('/api/settings')).then(r => r.json()).then(setSettings);
    // A unit let nightly has none, and then nothing below it draws anything
    fetch(scoped('/api/leases')).then(r => r.json()).then(d => setLeases(d.leases ?? [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);


  const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: settings?.currency ?? 'USD', maximumFractionDigits: 0 }).format(n);

  // YTD stats — tile and pacing metrics filter the current month to check-ins on
  // or before today.
  const todayStr = `${currentYear}-${String(currentMonthIdx + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const completedMonths = statement?.months.slice(0, elapsed) ?? [];

  // The month in progress, which only exists in the year we are in
  const curMonthStmt = year === currentYear ? statement?.months[currentMonthIdx] ?? null : null;
  const curActualBookings = curMonthStmt?.bookings.filter(b => b.checkIn <= todayStr) ?? [];
  const curActualGross = curActualBookings.reduce((s, b) => s + b.income, 0);
  const curActualNights = curActualBookings.reduce((s, b) => s + b.nights, 0);

  // Gross: filter to check-ins on or before today (revenue can be tracked to the day)
  const ytdGross = completedMonths.reduce((s, m) => s + m.grossRevenue, 0) + curActualGross;
  // Net income: completed months only — mixing partial-month revenue with full-month expenses/PITI is misleading
  const ytdNetIncome = completedMonths.reduce((s, m) => s + m.netIncome, 0);
  const daysInCurMonth = new Date(currentYear, currentMonthIdx + 1, 0).getDate();
  /** Days in the month being displayed, which is what the day chart lays out. */
  const daysInViewMonth = new Date(year, viewMonthIdx + 1, 0).getDate();
  const curMonthPartialOccupancy = curActualNights / daysInCurMonth;
  const occupancyMonthCount = completedMonths.length + (curMonthStmt ? 1 : 0);
  const ytdOccupancy = occupancyMonthCount > 0
    ? (completedMonths.reduce((s, m) => s + m.occupancyRate, 0) + curMonthPartialOccupancy) / occupancyMonthCount
    : 0;

  // P&L table uses completed months only — the only period where revenue and expenses are both fully settled

  // Aggregate YTD byPlatform for the platform table

  const growthPct = settings?.forecastGrowthByYear?.[String(year)] ?? settings?.forecastGrowthPct ?? 0;
  const growthFactor = growthPct / 100;

  // The year's gross goal: the one set on the property's plan, or — for a
  // property whose target predates plans — the revenue override the LT
  // Forecast page writes.
  const manualTarget = settings?.plans?.[String(year)]?.grossRevenue
    ?? settings?.forecastOverrides?.[String(year)]?.revenue
    ?? null;

  // Stored prior-year monthly actuals for seasonality — takes precedence over database records
  const storedPriorMonthly = settings?.forecastOverrides?.[String(year - 1)]?.monthlyRevenue ?? null;
  const effectivePriorMonthly: number[] | null =
    storedPriorMonthly ?? (prevStatement ? prevStatement.months.map(m => m.grossRevenue) : null);
  const effectivePriorAnnual = effectivePriorMonthly?.reduce((s, v) => s + v, 0) ?? 0;
  const effectiveMonthsWithData = effectivePriorMonthly?.filter(v => v > 0).length ?? 0;
  const prevHasData = effectiveMonthsWithData > 0;
  const useSeasonality = effectivePriorAnnual > 0;

  async function saveTarget() {
    if (!settings) return;
    const val = parseFloat(targetInput);
    if (isNaN(val) || val <= 0) return;
    // Into the plan, which is where a goal lives now — not into the year's
    // revenue override, which is what the year actually did
    const plans = { ...(settings.plans ?? {}) };
    plans[String(year)] = { ...(plans[String(year)] ?? {}), grossRevenue: val };
    const updated = { ...settings, plans };
    await fetch(scoped('/api/settings'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updated) });
    setSettings(updated);
    setEditingTarget(false);
  }

  async function saveSeasonality() {
    if (!settings) return;
    const values = seasonalityInputsRef.current.map(v => parseFloat(v.replace(/,/g, '')) || 0);
    const priorYear = String(year - 1);
    const overrides = { ...(settings.forecastOverrides ?? {}) };
    overrides[priorYear] = { ...(overrides[priorYear] ?? {}), monthlyRevenue: values };
    const updated = { ...settings, forecastOverrides: overrides };
    await fetch(scoped('/api/settings'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updated) });
    setSettings(updated);
  }

  function scheduleSeasonalitySave() {
    if (seasonalitySaveTimerRef.current) clearTimeout(seasonalitySaveTimerRef.current);
    seasonalitySaveTimerRef.current = setTimeout(saveSeasonality, 200);
  }
  function cancelSeasonalitySave() {
    if (seasonalitySaveTimerRef.current) { clearTimeout(seasonalitySaveTimerRef.current); seasonalitySaveTimerRef.current = null; }
  }

  async function saveOccTarget() {
    if (!settings) return;
    const val = parseFloat(occTargetInput);
    if (isNaN(val)) return;
    const updated = { ...settings, targetOccupancyPct: val };
    await fetch(scoped('/api/settings'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updated) });
    setSettings(updated);
    setEditingOccTarget(false);
  }

  async function saveAdrTarget() {
    if (!settings) return;
    const val = parseFloat(adrTargetInput);
    if (isNaN(val)) return;
    const updated = { ...settings, targetAdr: val };
    await fetch(scoped('/api/settings'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(updated) });
    setSettings(updated);
    setEditingAdrTarget(false);
  }

  function openSeasonalityEditor() {
    const existing = storedPriorMonthly ?? effectivePriorMonthly ?? Array(12).fill(0);
    setSeasonalityInputs(existing.map(v => v > 0 ? String(v) : ''));
    setEditingSeasonality(true);
    setEditingTarget(false);
  }

  // For seasonal distribution: zero-history months get the flat rate; the remaining
  // budget is split proportionally among months that had prior revenue.
  const priorNonZeroTotal = effectivePriorMonthly?.reduce((s, v) => s + v, 0) ?? 0;
  const priorZeroCount = effectivePriorMonthly?.filter(v => v === 0).length ?? 0;

  const monthlyForecasts: (number | null)[] = Array.from({ length: 12 }, (_, i) => {
    if (manualTarget) {
      if (useSeasonality && effectivePriorMonthly) {
        const prev = effectivePriorMonthly[i];
        const flatMonth = manualTarget / 12;
        if (prev === 0 || priorNonZeroTotal === 0) return Math.round(flatMonth);
        const proportionalBudget = manualTarget * ((12 - priorZeroCount) / 12);
        return Math.round(proportionalBudget * (prev / priorNonZeroTotal));
      }
      return Math.round(manualTarget / 12);
    }
    if (!effectivePriorMonthly) return null;
    const prev = effectivePriorMonthly[i];
    const straightLine = effectivePriorAnnual > 0 ? Math.round((effectivePriorAnnual / 12) * (1 + growthFactor)) : null;
    return prev > 0 ? Math.round(prev * (1 + growthFactor)) : straightLine;
  });

  const hasTarget = manualTarget != null || effectiveMonthsWithData > 0;
  const annualForecast = hasTarget
    ? (manualTarget ?? monthlyForecasts.reduce<number>((s, v) => s + (v ?? 0), 0))
    : null;

  // Day-by-day view of the selected month, shown in place of the year charts when
  // the period is This Month. Both the revenue chart and the occupancy chart read
  // from this: revenue is what the day earned, rate is what the night sold for.
  //
  // A booking's whole income lands on its check-in day, matching how the API
  // assigns revenue to months (checkIn prefix). Spreading it across nights would
  // leak revenue into adjacent months and the bars would stop summing to the
  // Earned figure in the tile above.
  //
  // Revenue alone reads wrong though: the rest of a multi-night stay has no bar,
  // which looks identical to a vacant night. So each night also carries its
  // occupancy, and the bar for a stay is drawn as one block spanning its nights
  // (see DayBar) over a shaded "booked" band.
  /**
   * Every stay the page holds, for the calendar to lay out.
   *
   * Last year's statement is in here too: a stay that checked in on 28
   * December still occupies the first nights of January.
   */
  const calendarStays = [
    ...(statement?.months.flatMap(m => m.bookings) ?? []),
    ...(prevStatement?.months.flatMap(m => m.bookings) ?? []),
  ].map(b => ({
    id: b.id,
    checkIn: b.checkIn, nights: b.nights, income: b.income,
    guestName: b.guestName, summary: b.summary, platform: b.platform,
  }));

  /**
   * A tenancy is an occupied night too.
   *
   * Without this a leased unit read as empty all year: every night counted as
   * lost to vacancy, priced at a rate it never had, while the occupancy figure
   * above said 100% — the same card disagreeing with itself. A lease is laid
   * out as one long stay at its nightly equivalent, which is what it is.
   */
  const leaseStays = leases.flatMap(l => {
    const end = effectiveEnd(l) ?? `${year}-12-31`;
    if (end < l.startDate) return [];
    const nights = daysBetween(l.startDate, end) + 1;
    const nightly = (l.monthlyRent * 12) / 365;
    return [{
      checkIn: l.startDate, nights, income: nightly * nights,
      guestName: l.tenantName, summary: l.tenantName, platform: undefined,
    }];
  });

  /** Everything that holds a night, however it was let. */
  const allStays = [...calendarStays, ...leaseStays];


  // Net income forecast uses a contribution-margin ratio so fixed PITI is handled correctly.
  // CM ratio = (net + PITI) / gross → isolates variable cost rate from fixed costs.
  // Prefer YTD actuals (best signal); fall back to prior year annual if no current data.
  const monthlyPITI = settings?.monthlyPITI ?? 0;
  // CM ratio uses completed months for both sides so gross and net cover the same period
  const completedGross = completedMonths.reduce((s, m) => s + m.grossRevenue, 0);
  const ytdPITITotal = monthlyPITI * completedMonths.length;
  const ytdCmRatio = completedGross > 0 ? (ytdNetIncome + ytdPITITotal) / completedGross : null;

  const prevAnnualGross = prevStatement ? prevStatement.months.reduce((s, m) => s + m.grossRevenue, 0) : 0;
  const prevAnnualNet = prevStatement ? prevStatement.months.reduce((s, m) => s + m.netIncome, 0) : 0;
  const prevCmRatio = prevAnnualGross > 0 ? (prevAnnualNet + monthlyPITI * 12) / prevAnnualGross : null;

  // Prior year covers 12 months with full seasonal balance; prefer it over the partial-year
  // YTD ratio which is skewed toward low-revenue off-season months.
  const cmRatio = prevCmRatio ?? ytdCmRatio;

  const monthlyNetForecasts: (number | null)[] = Array.from({ length: 12 }, (_, i) => {
    if (cmRatio == null || monthlyForecasts[i] == null) return null;
    return Math.round(monthlyForecasts[i]! * cmRatio - monthlyPITI);
  });

  // Only gross revenue has a goal anyone set. Net revenue and operating income
  // are that same goal kept at the margins the property actually ran at last
  // year — a derived mark rather than a figure anyone chose, and the only way to
  // hold four layers to one target. It scales the fixed part of operating costs
  // with revenue, which a thin month does not really do; cash flow avoids that
  // by using the contribution margin above and subtracting the mortgage whole.
  const prevNetRevenueMargin = prevStatement && prevAnnualGross > 0
    ? prevStatement.months.reduce((s, m) => s + m.netRevenue, 0) / prevAnnualGross : null;
  const prevOperatingMargin = prevStatement && prevAnnualGross > 0
    ? prevStatement.months.reduce((s, m) => s + m.operatingIncome, 0) / prevAnnualGross : null;
  const atMargin = (margin: number | null) =>
    monthlyForecasts.map(v => (v == null || margin == null ? null : Math.round(v * margin)));

  /**
   * A layer's own annual plan, spread across the months in the same shape the
   * gross goal takes.
   *
   * A figure somebody set for the year beats anything derived from it, but it
   * still has to land month by month to be paced against — and it lands the
   * way revenue does, not in even twelfths, or a January would read ahead and
   * a July behind for reasons that have nothing to do with how either was run.
   */
  const planShape = monthlyForecasts.reduce<number>((s, v) => s + (v ?? 0), 0);
  const spreadPlan = (annual: number | undefined): (number | null)[] | null => {
    if (annual == null || planShape <= 0) return null;
    return monthlyForecasts.map(v => (v == null ? null : Math.round(annual * (v / planShape))));
  };
  const setPlan = settings?.plans?.[String(year)];
  // Cash flow is spread before the mortgage and charged it whole each month,
  // for the same reason the derived version is: the payment is fixed.
  const setNetIncomePlan = setPlan?.netIncome == null
    ? null
    : spreadPlan(setPlan.netIncome + monthlyPITI * 12)?.map(v => (v == null ? null : v - monthlyPITI)) ?? null;

  /** Each layer's plan for every month of this year, Jan–Dec. */
  const monthlyPlans: Record<MetricKey, (number | null)[]> = {
    grossRevenue: monthlyForecasts,
    netRevenue: spreadPlan(setPlan?.netRevenue) ?? atMargin(prevNetRevenueMargin),
    operatingIncome: spreadPlan(setPlan?.operatingIncome) ?? atMargin(prevOperatingMargin),
    netIncome: setNetIncomePlan ?? monthlyNetForecasts,
  };

  // ── Selected period ────────────────────────────────────────────────────────
  // One window drives the revenue, net income and occupancy tiles, so the whole
  // page reports the same span. Months, not days: targets and actuals are
  // monthly, so a day picker would imply precision the data does not have.
  const monthsFor = (p: Period): { year: number; mi: number }[] => {
    if (p === 'month') return [{ year, mi: viewMonthIdx }];
    if (p === 'year') return Array.from({ length: 12 }, (_, i) => ({ year, mi: i }));
    if (p === 'ytd') return Array.from({ length: elapsed + 1 }, (_, i) => ({ year, mi: i }));
    // Twelve whole months ending with the one in progress, so it reaches back
    // into last year for all but December.
    if (p === 'ttm') {
      return Array.from({ length: 12 }, (_, i) => {
        const offset = currentMonthIdx - 11 + i;
        return offset < 0
          ? { year: year - 1, mi: offset + 12 }
          : { year, mi: offset };
      });
    }
    if (!customFrom || !customTo || customFrom > customTo) return [];
    // Any year the range names, not just the two that happen to be on screen:
    // a window can start in one year and end in another well clear of it.
    const out: { year: number; mi: number }[] = [];
    for (const y of customYears) {
      for (let mi = 0; mi < 12; mi++) {
        const key = `${y}-${String(mi + 1).padStart(2, '0')}`;
        if (key >= customFrom && key <= customTo) out.push({ year: y, mi });
      }
    }
    return out;
  };

  /**
   * The windows worth offering, which is not always all of them.
   *
   * In December the trailing twelve months, the year to date and the full
   * year are the same twelve months, so the filter showed three buttons that
   * did nothing to each other. Any window that duplicates another is dropped,
   * and the plainest name for those months is the one kept: Full Year says
   * what January to December is, where "12 Months" only says how many.
   */
  const spanOf = (p: Period) => monthsFor(p).map(m => `${m.year}-${m.mi}`).join(',');
  const periodChoices: { id: Period; label: string }[] = (() => {
    // Year to date and the trailing twelve months both mean today, so they are
    // meaningless on any other year. A custom range is not: it names its own
    // months and reaches wherever the pickers do.
    if (year !== currentYear) {
      return [{ id: 'month', label: 'Month' }, { id: 'year', label: 'Full Year' }, { id: 'custom', label: 'Custom' }];
    }
    const yearSpan = spanOf('year');
    const ytdSpan = spanOf('ytd');
    const out: { id: Period; label: string }[] = [{ id: 'month', label: 'Month' }];
    if (spanOf('ttm') !== yearSpan && spanOf('ttm') !== ytdSpan) out.push({ id: 'ttm', label: '12 Months' });
    if (ytdSpan !== yearSpan) out.push({ id: 'ytd', label: 'YTD' });
    out.push({ id: 'year', label: 'Full Year' }, { id: 'custom', label: 'Custom' });
    return out;
  })();
  /** A choice that is no longer offered falls back to the window that absorbed it. */
  const period: Period = periodChoices.some(c => c.id === periodChoice) ? periodChoice : 'year';

  const periodMonths: { year: number; mi: number }[] = monthsFor(period);

  const monthsOfYear = (y: number) => statements[yearKey(y)]?.months;
  const monthStmt = ({ year: y, mi }: { year: number; mi: number }) => monthsOfYear(y)?.[mi];

  /**
   * The months the chart draws.
   *
   * A custom window names its own months and may now leave the year it was
   * opened from, so the chart follows it rather than drawing a year the tiles
   * above are no longer reporting. Every other window is read against the
   * whole of the year on screen, which is the context those windows sit in.
   */
  const chartMonths: { year: number; mi: number }[] = period === 'custom'
    ? periodMonths
    : Array.from({ length: 12 }, (_, i) => ({ year, mi: i }));
  /** A window across a year boundary needs the year on each label to read. */
  const chartSpansYears = chartMonths.length > 0 && chartMonths[0].year !== chartMonths[chartMonths.length - 1].year;
  /** What the category axis calls a month, which is what everything on the chart is keyed on. */
  const chartLabel = (m: { year: number; mi: number }) =>
    chartSpansYears ? `${MONTHS[m.mi]} '${String(m.year).slice(2)}` : MONTHS[m.mi];

  // Selected month data. The chart hands back a position in what it drew, so
  // it is resolved against that and not against the year on screen.
  const selChartMonth = selectedMonth !== null ? chartMonths[selectedMonth] ?? null : null;
  const selMonth: MonthlyStatement | null = selChartMonth ? monthStmt(selChartMonth) ?? null : null;
  const selAvgStay = selMonth && selMonth.bookings.filter(b => b.income > 0).length > 0 ? selMonth.totalNights / selMonth.bookings.filter(b => b.income > 0).length : null;

  const ttmFirst = periodMonths[0];
  const periodLabel = period === 'month' ? `${MONTHS_LONG[viewMonthIdx]} ${year}`
    : period === 'ttm'
      ? ttmFirst
        ? `${MONTHS[ttmFirst.mi]} ${ttmFirst.year} – ${MONTHS[currentMonthIdx]} ${year}`
        : 'trailing 12 months'
    : period === 'ytd' ? `${year} to date`
    : period === 'year' ? `${year}`
    : customFrom && customTo ? `${customFrom} to ${customTo}` : 'custom range';

  // What a layer is held to for one month. Only the viewed year carries a
  // plan; a month outside it is its own baseline, so a custom range reaching
  // into another year takes no variance from those months.
  const monthPlan = (key: MetricKey, m: { year: number; mi: number }) => {
    if (m.year === year) return monthlyPlans[key][m.mi] ?? 0;
    if (key === 'grossRevenue' && m.year === year - 1) return effectivePriorMonthly?.[m.mi] ?? 0;
    return monthStmt(m)?.[key] ?? 0;
  };

  /**
   * The same window, a year earlier.
   *
   * Month for month rather than a flat subtraction of twelve, so a window
   * that straddles a year boundary compares October to October and March to
   * March. A custom range of six months is read against the same six.
   */
  const priorMonths = periodMonths.map(m => ({ year: m.year - 1, mi: m.mi }));
  /**
   * Whether last year has anything to say.
   *
   * A property that did not exist a year ago would otherwise show every layer
   * up by infinity against nothing, which is not a comparison.
   */
  const priorHasData = priorMonths.some(m => {
    const st = monthStmt(m);
    return st != null && (st.grossRevenue !== 0 || st.totalNights !== 0 || st.leasedDays !== 0);
  });

  /**
   * What to call the window a year back.
   *
   * A window inside one year is that year; one that straddles two is named by
   * both, so "Oct 2025 – Mar 2026" is not labelled simply "2025".
   */
  const priorRangeLabel = (() => {
    if (priorMonths.length === 0) return 'Last year';
    const first = priorMonths[0].year;
    const last = priorMonths[priorMonths.length - 1].year;
    return first === last ? String(first) : `${first}–${last}`;
  })();


  /** Every layer's actual and plan for the window, so the tiles and the chart
   *  beneath them cannot disagree about what the period earned. */
  const periodTotals = METRICS.reduce((acc, { key }) => {
    acc[key] = {
      actual: periodMonths.reduce((s, m) => s + (monthStmt(m)?.[key] ?? 0), 0),
      plan: periodMonths.reduce((s, m) => s + monthPlan(key, m), 0),
      prior: priorHasData ? priorMonths.reduce((s, m) => s + (monthStmt(m)?.[key] ?? 0), 0) : null,
    };
    return acc;
  }, {} as Record<MetricKey, { actual: number; plan: number; prior: number | null }>);

  const periodGrossActual = periodTotals.grossRevenue.actual;


  // A period that has not finished is the only one where pace differs from the
  // final result; once it closes, pace is the result.

  const selectedMetric = METRICS.find(mt => mt.key === metric) ?? METRICS[0];


  /**
   * The fair comparison for a layer over the window, or null while there is
   * nothing yet to judge.
   *
   * A dated layer is measured against the share of its plan that should have
   * landed by now. A layer carrying whole months of cost is measured on the
   * months that have closed instead, because the month in progress has all of
   * its costs and only part of its revenue — against a whole month's plan it
   * would read as a loss every time, which is the one thing a tile must not do.
   * The day-by-day chart is what reports the month in progress for those.
   */
  /**
   * How a layer stands against its plan for the window.
   *
   * One basis, the same the tiles and the bars use: everything on the books for
   * the window against the whole of the window's plan. There used to be a
   * second, to-date basis here -- the plan scaled to the day and the actual
   * counting only guests who had arrived -- which existed because a month in
   * progress looks short against a whole month's plan. It does not, when its
   * revenue is read off the books: a December with every night sold holds all
   * of its revenue on the sixth. The two bases disagreed by whatever the month
   * in progress had booked but not yet hosted, which is how a tile reading
   * ahead sat above a chart reading behind.
   */
  const fairPace = (key: MetricKey) => {
    const { actual, plan } = periodTotals[key];
    if (plan === 0) return null;
    return { plan, actual, pct: ((actual - plan) / Math.abs(plan)) * 100 };
  };

  // Occupancy is a rate: average across the window rather than a sum.
  const periodNights = periodMonths.reduce((s, m) => s + (monthStmt(m)?.totalNights ?? 0), 0);
  // Rate, so it divides the window's revenue by its nights rather than
  // averaging monthly rates — a month with 2 nights must not weigh the same as
  // a month with 28.
  const periodAdr = periodNights > 0 ? periodGrossActual / periodNights : null;
  const periodOccMonths = periodMonths.map(monthStmt).filter((m): m is NonNullable<typeof m> => !!m);
  const periodOccActual = periodOccMonths.length
    ? periodOccMonths.reduce((s, m) => s + m.occupancyRate, 0) / periodOccMonths.length
    : null;

  // The same two a year earlier, by the same arithmetic: occupancy averaged
  // across the window's months, the rate taken over the window's nights.
  const priorOccMonths = priorHasData
    ? priorMonths.map(monthStmt).filter((m): m is NonNullable<typeof m> => !!m)
    : [];
  const priorOccActual = priorOccMonths.length
    ? priorOccMonths.reduce((s, m) => s + m.occupancyRate, 0) / priorOccMonths.length
    : null;
  const priorNights = priorOccMonths.reduce((s, m) => s + m.totalNights, 0);
  const priorGross = periodTotals.grossRevenue.prior;
  const priorAdr = priorNights > 0 && priorGross != null ? priorGross / priorNights : null;
  // Revenue per available night, taken from its definition rather than as
  // occupancy times rate. Those two only multiply out to it while they share a
  // denominator, and they no longer do: occupancy counts the nights OF the
  // month, while ADR divides by the nights of the stays that checked in during
  // it -- deliberately different for a stay that runs past the month's end.
  // Each month carries its own year, so a window spanning a year boundary gets
  // the right February.
  const periodAvailableNights = periodMonths.reduce(
    (s, m) => s + new Date(m.year, m.mi + 1, 0).getDate(), 0,
  );
  const periodRevpar = periodAvailableNights > 0
    ? periodGrossActual / periodAvailableNights
    : null;

  /**
   * The selected layer through the month in progress, day by day.
   *
   * Only the revenue side has dates: bookings carry them, while expenses reach
   * the dashboard as monthly category totals and the mortgage as one figure. So
   * rather than invent a daily cost, the month opens at whatever it has already
   * committed and climbs as stays check in. Gross revenue opens at zero; the
   * layers beneath it open in the red, which is why crossing zero is the day the
   * month paid for itself.
   *
   * It mirrors buildPnL so the last point equals the month's own figure:
   *   netIncome = gross − platformFees − fastPay − tax − refunds − opex − piti
   * The per-booking terms are dated; refunds, operating expenses and the
   * mortgage form the opening debt of whichever layers include them.
   */
  const cumulativeData: ProgressPoint[] = (() => {
    if (period !== 'month') return [];
    const m = statement?.months[viewMonthIdx];
    if (!m) return [];
    const committed =
      metric === 'grossRevenue' ? 0
        : metric === 'netRevenue' ? m.refunds
        : metric === 'operatingIncome' ? m.refunds + m.totalOperatingExpenses
        : m.refunds + m.totalOperatingExpenses + m.piti;

    const byDay = new Array<number>(daysInViewMonth).fill(0);
    const grossByDay = new Array<number>(daysInViewMonth).fill(0);
    for (const b of m.bookings) {
      // Slice the day out of YYYY-MM-DD; Date would shift it across timezones
      const d = Number(b.checkIn.slice(8, 10));
      if (d < 1 || d > daysInViewMonth) continue;
      grossByDay[d - 1] += b.income;
      byDay[d - 1] += metric === 'grossRevenue'
        ? b.income
        : b.income - (b.platformFee ?? 0) - (b.fastPayFee ?? 0)
          - (b.taxRemitted ?? 0) - (b.taxWithheld ?? 0);
    }

    const isLiveMonth = year === currentYear && viewMonthIdx === currentMonthIdx;
    return runningFrom(
      -committed, byDay, isLiveMonth ? now.getDate() : daysInViewMonth,
      // On the gross chart this would be the same line drawn twice
      metric === 'grossRevenue' ? undefined : grossByDay,
    );
  })();

  /**
   * What the month owed before it sold a night: the depth `cumulativeData`
   * opens at, shaded on the chart so the climb out of it is visible.
   */
  const monthCommitted = (() => {
    const m = statement?.months[viewMonthIdx];
    if (!m || period !== 'month') return 0;
    return DEDUCTIONS
      .filter(d => !d.dated && deductedFrom(d.from, metric))
      .reduce((s, d) => s + d.pick(m), 0);
  })();

  /**
   * Where the period's gross revenue went to arrive at the selected layer.
   *
   * The chart can only show the shape of a layer over time, and for every layer
   * but gross revenue that shape is the same staircase moved down — the costs
   * are monthly figures, so they offset the line without bending it. What they
   * cost is a composition, not a trend, so it is drawn as one.
   */
  const bridge = (() => {
    if (metric === 'grossRevenue' || periodMonths.length === 0) return null;
    const months = periodMonths.map(monthStmt).filter((m): m is NonNullable<typeof m> => !!m);
    const taken = DEDUCTIONS
      .filter(d => deductedFrom(d.from, metric))
      .map(d => ({ label: d.label, color: d.color, amount: months.reduce((s, m) => s + d.pick(m), 0) }))
      .filter(t => t.amount > 0);
    const gross = periodTotals.grossRevenue.actual;
    const left = periodTotals[metric].actual;
    // When the costs outrun the revenue there is no remainder to draw, and the
    // bar fills with them — which is the honest picture of a month that lost money
    const scale = Math.max(gross, taken.reduce((s, t) => s + t.amount, 0));
    return { gross, taken, left, scale };
  })();

  /**
   * The year month by month for the selected layer: what each month did, and
   * the plan running across them.
   *
   * Every month carries its figure, including ones with no plan behind them —
   * a month nobody set a number for still earned what it earned, and leaving
   * its bar out made a hole in the year that looked like a hole in the
   * revenue.
   *
   * Months not yet reached are drawn grey: those bars are what is already on
   * the books, not what was earned.
   */
  const monthChartData: MonthDatum[] = chartMonths.map(m => ({
    name: chartLabel(m),
    actual: monthStmt(m)?.[metric] ?? 0,
    // Only the year on screen carries a plan; a month outside it is held to
    // itself, which is what the tiles do with those months too.
    target: m.year === year ? monthlyPlans[metric][m.mi] ?? null : monthPlan(metric, m),
    isCurrent: m.year === currentYear && m.mi === currentMonthIdx,
    // Grey from the month in progress onward. Those months are still selling,
    // so a bar under the line is revenue left to sell rather than revenue
    // missed — which is how the months past today were already drawn, and now
    // how the one in progress is too.
    isForecast: m.year > currentYear || (m.year === currentYear && m.mi >= elapsed),
    // The same month a year earlier, so the bars can be read against what the
    // property did then and not only against what was asked of it.
    prior: priorHasData ? monthStmt({ year: m.year - 1, mi: m.mi })?.[metric] ?? null : null,
  }));

  /**
   * The lease dates falling in this year, against the months they fall in.
   *
   * A notice date drops out once the tenancy has ended — nobody is renewing
   * that — and an end is the effective one, the actual move-out where there was
   * one, because that is when the unit really empties.
   */
  const chartMilestones: ChartMilestone[] = leases.flatMap(l => {
    // Against the months drawn, not against the year: a custom window can
    // leave the year, and a dot on a month the chart is not showing lands
    // nowhere.
    const at = (date: string | null | undefined, kind: 'notice' | 'end') => {
      if (!date) return [];
      const m = { year: Number(date.slice(0, 4)), mi: Number(date.slice(5, 7)) - 1 };
      if (!chartMonths.some(c => c.year === m.year && c.mi === m.mi)) return [];
      return [{ month: chartLabel(m), kind, label: `${kind === 'notice' ? 'Notice due' : 'Ends'} ${date} · ${l.tenantName}` }];
    };
    return [
      ...(l.terminatedOn ? [] : at(l.renewalNoticeDate, 'notice')),
      ...at(effectiveEnd(l), 'end'),
    ];
  });


  /**
   * Is there anything to show for the year on screen?
   *
   * Earned-to-date was the test, which is nothing at all in a year that has
   * not started — so a year ahead holding next summer's bookings reported
   * "No data yet. Import your earnings CSV" over the top of them.
   */
  const hasData = (statement?.months.some(m => m.grossRevenue > 0) ?? false) || ytdGross > 0;

  // Occupancy baseline: prior year avg → YTD (if 3+ months in) → manual setting → 70%
  // Require ≥6 months with >5% occupancy so sparse/revenue-only imports don't corrupt the baseline
  const prevYearOcc = (() => {
    if (!prevStatement) return null;
    const meaningfulMonths = prevStatement.months.filter(m => m.occupancyRate > 5);
    if (meaningfulMonths.length < 6) return null;
    return prevStatement.months.reduce((s, m) => s + m.occupancyRate, 0) / 12;
  })();
  const effectiveOccBaseline =
    prevYearOcc ??
    (elapsed >= 2 ? ytdOccupancy : null) ??
    settings?.targetOccupancyPct ??
    70;
  const occBaselineLabel =
    prevYearOcc != null ? `${year - 1} avg` :
    elapsed >= 2 ? 'YTD avg' :
    settings?.targetOccupancyPct != null ? 'manual' : '70% default';

  // Revenue target controls: derive the ADR needed to hit it at the occupancy baseline
  const derivedAdrTarget = manualTarget != null && effectiveOccBaseline > 0
    ? Math.round(manualTarget / (365 * effectiveOccBaseline / 100))
    : null;

  // What to show on the cards
  const displayOccTarget = manualTarget != null ? effectiveOccBaseline : (settings?.targetOccupancyPct ?? null);
  const displayAdrTarget = derivedAdrTarget ?? settings?.targetAdr ?? null;

  const targetOcc = displayOccTarget;
  const occVariance = targetOcc != null ? ytdOccupancy - targetOcc : null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function handleChartClick(data: any) {
    const idx: number | null | undefined = data?.activeTooltipIndex;
    if (idx != null) setSelectedMonth(prev => prev === idx ? null : idx);
  }


  return (
    <div className="max-w-6xl mx-auto">
      {/* A unit with no stays yet has nothing to chart, so say what it is
          waiting for rather than showing a page of zeroes. */}
      {!hasData && settings && (
        <PropertySetup
          propertyName={settings.propertyName}
          hasPITI={(settings.monthlyPITI ?? 0) > 0}
          hasTarget={manualTarget != null}
        />
      )}

      {/* ── Period filter: drives every tile on the page ── */}
      {!selMonth && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-6">
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Which year. Next year already holds bookings, and a year
                behind is the record of how it went — both are worth looking
                at, and neither was reachable. */}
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
            {/* Only the windows that differ from one another — see
                `periodChoices`, which drops the duplicates December creates
                and the to-date windows a future year cannot have. */}
            {periodChoices.map(({ id, label }) => (
              <button
                key={id}
                onClick={() => {
                  // An empty custom range reports nothing, so it opens on the
                  // year being viewed and is narrowed from there
                  if (id === 'custom' && !customFrom && !customTo) {
                    setCustomFrom(`${year}-01`);
                    setCustomTo(`${year}-12`);
                  }
                  setPeriod(id);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  period === id
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-200 text-slate-600 hover:border-emerald-300 bg-white'
                }`}
              >
                {label}
              </button>
            ))}
            {period === 'month' && (
              <div className="ml-1 pl-2 border-l border-slate-200">
                <MonthStepper
                  value={`${year}-${String(viewMonthIdx + 1).padStart(2, '0')}`}
                  onChange={m => {
                    // The stepper carries the year with it, so walking past
                    // December lands in January of the next one
                    setYear(Number(m.slice(0, 4)));
                    setViewMonthIdx(Number(m.slice(5, 7)) - 1);
                  }}
                  min={`${firstYear}-01`}
                  // Forward past today is allowed here, unlike the list pages:
                  // a month ahead holds confirmed bookings worth looking at.
                  max={`${lastYear}-12`}
                />
              </div>
            )}
          </div>
          {period === 'custom' && (
            <div className="flex items-center gap-2 sm:ml-auto">
              <input
                type="month" value={customFrom} onChange={e => setCustomFrom(e.target.value)}
                min={`${firstYear}-01`} max={`${lastYear}-12`}
                className="text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
                aria-label="From month"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="month" value={customTo} onChange={e => setCustomTo(e.target.value)}
                min={`${firstYear}-01`} max={`${lastYear}-12`}
                className="text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
                aria-label="To month"
              />
            </div>
          )}
        </div>
      )}

      {/* ── Financial performance: one chart, four layers ──
          Gross revenue and cash flow were two sections whose charts were the
          same chart on different money. The tiles are now the filter: each one
          reports its layer for the selected period and puts that layer on the
          chart below. */}
      <section className="bg-white border border-slate-200 rounded-xl shadow-sm mb-6 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <h2 className="text-xs uppercase tracking-wide text-slate-900 font-semibold">Financial Performance</h2>
          {/* The annual target, and the shape it is spread over, drive every
              plan figure in this section — so the controls that set them belong
              to the section rather than to one layer's tile. */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={openSeasonalityEditor}
              className="text-slate-300 hover:text-slate-500 transition-colors"
              title={`Edit ${year - 1} monthly actuals — sets how the annual target splits across months`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setTargetInput(manualTarget != null ? String(manualTarget)
                  : annualForecast != null ? String(Math.round(annualForecast)) : '');
                setEditingTarget(true);
              }}
              className="text-slate-300 hover:text-slate-500 transition-colors"
              title={`Edit the ${year} revenue target`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {editingTarget && (
          <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
            <span className="text-xs text-slate-500 whitespace-nowrap">{year} revenue target</span>
            <span className="text-sm text-slate-400">$</span>
            <input
              type="number" value={targetInput} onChange={e => setTargetInput(e.target.value)}
              onBlur={saveTarget} onKeyDown={e => e.key === 'Enter' && saveTarget()}
              className="flex-1 min-w-0 text-sm border border-slate-200 rounded-lg px-2 py-1"
              placeholder="68500" autoFocus
            />
            <button onMouseDown={e => e.preventDefault()} onClick={() => setEditingTarget(false)} className="text-slate-300 hover:text-slate-500">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Prior-year monthly actuals: what the annual target is spread over */}
        {editingSeasonality && (
          <div className="mx-5 my-4 bg-slate-50 border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-1">
              <p className="font-semibold text-slate-800">{year - 1} Monthly Revenue</p>
              <button onMouseDown={e => e.preventDefault()} onClick={() => { cancelSeasonalitySave(); setEditingSeasonality(false); }} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Enter your actual {year - 1} gross revenue per month. Monthly targets will be distributed proportionally.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 mb-4">
              {MONTHS_LONG.map((month, i) => (
                <div key={i}>
                  <label className="text-xs text-slate-500 block mb-1">{month}</label>
                  <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden">
                    <span className="text-xs text-slate-400 px-2">$</span>
                    <input
                      type="number"
                      value={seasonalityInputs[i]}
                      onChange={e => {
                        const next = [...seasonalityInputs];
                        next[i] = e.target.value;
                        setSeasonalityInputs(next);
                      }}
                      onBlur={scheduleSeasonalitySave}
                      onFocus={cancelSeasonalitySave}
                      className="flex-1 text-sm py-1.5 pr-2 outline-none min-w-0"
                      placeholder="0"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <button onMouseDown={e => e.preventDefault()} onClick={() => { cancelSeasonalitySave(); setEditingSeasonality(false); }} className="text-slate-500 text-sm hover:text-slate-700">Close</button>
              <span className="text-xs text-slate-400 ml-auto">
                Total: {fmt(seasonalityInputs.reduce((s, v) => s + (parseFloat(v) || 0), 0))}
              </span>
            </div>
          </div>
        )}

        {/* ── The four layers, each one a filter for the chart below ── */}
        {!selMonth && (periodMonths.length === 0 ? (
          <div className="px-5 py-4">
            <p className="text-sm text-slate-400">Pick a start and end month.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 px-5 py-4">
            {METRICS.map(mt => {
              const { actual, plan, prior } = periodTotals[mt.key];
              const hasPlan = plan !== 0;
              // The verdict is read against where the plan should stand by now,
              // not against the whole window — mid-month every layer is short of
              // a figure it still has half a month to earn.
              const tilePace = fairPace(mt.key);
              // A year nobody has lived yet cannot be behind. What it holds is
              // what is already sold for it, and calling 15% of next year's
              // plan "Behind" in December says the selling period is over
              // when it has not started.
              const verdict = ahead
                ? { label: 'On the books', color: 'text-slate-400' }
                : tilePace ? paceStatus(tilePace.pct) : null;
              const pctOfPlan = planShare(actual, plan);
              const tileYoy = yoyChange(actual, prior);
              const on = metric === mt.key;
              return (
                <button
                  key={mt.key}
                  type="button"
                  onClick={() => setMetric(mt.key)}
                  aria-pressed={on}
                  title={mt.tip}
                  // Cards rather than cells of a grid: these are the filter for
                  // the chart below, and as flush panes divided by hairlines
                  // they read as a readout rather than as four things to press.
                  // The border stays one pixel in every state so selecting a
                  // tile cannot nudge the row; the selected one is marked by
                  // colour and a ring, neither of which takes up space.
                  className={`text-left px-3 sm:px-4 py-4 rounded-xl border bg-white shadow-sm
                    transition-all duration-150
                    focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50
                    ${on
                      ? 'border-emerald-500 ring-1 ring-emerald-500/20 shadow-md'
                      : 'border-emerald-200 hover:border-emerald-400 hover:shadow-md'}`}
                  // The selected tile is washed in its own layer's colour,
                  // fading out towards the chart it is driving. Faded to the
                  // same hue at zero alpha rather than to `transparent`, which
                  // interpolates through grey and dirties the middle of the
                  // gradient.
                  style={on
                    ? { backgroundImage: `linear-gradient(180deg, ${mt.color}26 0%, ${mt.color}00 100%)` }
                    : undefined}
                >
                  <p className={`text-[11px] uppercase tracking-wide font-semibold truncate ${on ? 'text-slate-700' : 'text-slate-400'}`}>
                    {mt.label}
                  </p>
                  <div className="flex items-center justify-between gap-2 sm:gap-3 mt-1">
                    <div className="min-w-0">
                      {/* A notch smaller where two cards share a phone: at the
                          full size the figure outgrows its column and runs
                          under the ring beside it. */}
                      <p className={`text-lg sm:text-xl font-bold leading-tight ${actual < 0 ? 'text-red-600' : 'text-slate-900'}`}>
                        {fmt(actual)}
                      </p>
                      {/* The verdict sits on its own line rather than trailing
                          the plan. Together they were one line long enough to
                          wrap on some cards and not others, which left the four
                          titles sitting at different heights -- and when it
                          truncated instead, the verdict was the half that went. */}
                      <p className="text-[11px] mt-0.5 text-slate-400 truncate">
                        {hasPlan ? `of ${fmt(plan)} plan` : 'no plan for this period'}
                      </p>
                      {verdict && (
                        <p className={`text-[11px] font-medium truncate ${verdict.color}`}>
                          {verdict.label}
                        </p>
                      )}
                      {/* The same window a year earlier. A plan says whether
                          the period met what was asked of it; this says
                          whether the property is growing, which a plan set
                          too low or too high cannot. */}
                      {tileYoy && (
                        <p
                          className={`text-[11px] truncate ${tileYoy.color}`}
                          title={`${fmt(prior ?? 0)} over the same months last year`}
                        >
                          {tileYoy.label}
                        </p>
                      )}
                    </div>
                    {/* The same ring the portfolio tiles use, so a share of plan
                        is drawn one way across the app. Its colour follows the
                        verdict rather than the layer, so the ring and the words
                        beside it can never disagree. A planned loss that has
                        been beaten fills the ring, which is what beating it
                        looks like. */}
                    <PacingRing
                      pct={pctOfPlan}
                      color={ahead ? '#94a3b8' : verdict?.color === 'text-red-600' ? '#f43f5e' : '#10b981'}
                      label={`${mt.label}: ${pctOfPlan == null ? 'no plan' : `${Math.round(pctOfPlan)}% of plan`}`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        ))}

        {/* ── The selected layer, actual against plan ── */}
        <div className="px-5 py-4">
          <div className="flex items-start justify-between gap-3 mb-4">
            <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" style={{ color: selectedMetric.color }} />
              {selectedMetric.label}
              <InfoTip label="How to read this chart">
                {selectedMetric.tip}{' '}
                {period === 'month'
                  ? selectedMetric.breakeven
                    ? 'The month opens at the costs it has already committed — the shaded block, divided at each cost — and climbs as stays check in, so crossing zero is the day it paid for itself. The bar below names each cost; hover any day for the revenue in by then.'
                    : 'Adding up through the month, dashed where it is booked but not yet earned. The flat line is the plan. Hover any day for the gross revenue in by then and what had been taken out of it.'
                  : 'Each bar is how far a month stands above or below its plan, on everything booked for it. Grey from this month on, where the gap is revenue left to sell rather than revenue missed. The faint line is the level itself. Click a month to drill into its P&L.'}
              </InfoTip>
            </p>
          </div>
          {!hasData ? (
            <div className="h-[300px] flex items-center justify-center text-slate-400 text-sm">
              No data yet. Import your earnings CSV to get started.
            </div>
          ) : period === 'month' ? (
            <MonthProgressChart
              points={cumulativeData}
              monthLabel={MONTHS_LONG[viewMonthIdx]}
              fmt={fmt}
              target={periodTotals[metric].plan !== 0 ? periodTotals[metric].plan : null}
              color={selectedMetric.color}
              breakeven={selectedMetric.breakeven}
              committed={monthCommitted}
            />
          ) : (
            <>
              <YearMonthChart
                data={monthChartData}
                fmt={fmt}
                selectedIndex={selectedMonth}
                onSelect={handleChartClick}
                actualLabel={selectedMetric.label}
                pendingNote="No plan for this month"
                milestones={chartMilestones}
              />
              {chartMilestones.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-400">
                  {chartMilestones.map(m => (
                    <span key={m.label} className="flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${m.kind === 'notice' ? 'bg-amber-500' : 'bg-red-500'}`} />
                      {m.label}
                    </span>
                  ))}
                </div>
              )}
              {/* Three encodings on one chart is two more than reads
                  without naming them. Only shown once there is a second line
                  to tell apart. */}
              {priorHasData && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <svg width="16" height="2" aria-hidden><line x1="0" y1="1" x2="16" y2="1" stroke="#475569" strokeWidth="2" strokeDasharray="4 3" /></svg>
                    Plan
                  </span>
                  <span className="flex items-center gap-1.5">
                    <svg width="16" height="2" aria-hidden><line x1="0" y1="1" x2="16" y2="1" stroke="#94a3b8" strokeWidth="1.5" /></svg>
                    {priorRangeLabel}
                  </span>
                </div>
              )}
              {!prevHasData && manualTarget == null && (
                <p className="text-xs text-amber-700 border border-amber-200 rounded-lg px-3 py-2 mt-3">
                  No prior-year data — set an annual target with the pencil above to enable the plan, or{' '}
                  <a href="/settings" className="underline font-medium">import {year - 1} baseline data</a>.
                </p>
              )}
            </>
          )}

          {/* ── What the period's revenue went on to reach this layer ──
              The chart shows the shape over time; this shows the composition,
              which is the part a running total cannot draw. */}
          {hasData && bridge && bridge.scale > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <p className="text-[11px] text-slate-400 mb-2">
                Where {fmt(bridge.gross)} of gross revenue went · {periodLabel}
              </p>
              <div className="flex h-2.5 rounded-full overflow-hidden bg-slate-100">
                {bridge.taken.map(t => (
                  <div
                    key={t.label}
                    style={{ width: `${(t.amount / bridge.scale) * 100}%`, background: t.color }}
                    title={`${t.label}: ${fmt(t.amount)}`}
                  />
                ))}
                {bridge.left > 0 && (
                  <div
                    style={{ width: `${(bridge.left / bridge.scale) * 100}%`, background: selectedMetric.color }}
                    title={`${selectedMetric.label}: ${fmt(bridge.left)}`}
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5 text-[11px]">
                {bridge.taken.map(t => (
                  <span key={t.label} className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: t.color }} />
                    <span className="text-slate-400">{t.label}</span>
                    <span className="text-slate-600 font-medium">−{fmt(t.amount)}</span>
                  </span>
                ))}
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: selectedMetric.color }} />
                  <span className="text-slate-400">{selectedMetric.label}</span>
                  <span className={`font-semibold ${bridge.left < 0 ? 'text-red-600' : 'text-slate-800'}`}>
                    {fmt(bridge.left)}
                  </span>
                </span>
                {/* "−38% of gross kept" is not a sentence. A period whose costs
                    outran its revenue says so instead. */}
                <span className="text-slate-400 ml-auto">
                  {bridge.gross <= 0 ? null
                    : bridge.left >= 0 ? `${((bridge.left / bridge.gross) * 100).toFixed(0)}% of gross kept`
                    : `costs ran ${fmt(-bridge.left)} past revenue`}
                </span>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl shadow-sm mb-6 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-100">
          <h2 className="text-xs uppercase tracking-wide text-slate-900 font-semibold">Occupancy &amp; Pricing</h2>
        </div>

      {/* The two levers, and one verdict on the pair of them. */}
      {!selMonth && hasData && (() => {
        if (periodMonths.length === 0) return null;
        const occ = periodOccActual;
        const occYoy = yoyPoints(occ, priorOccActual);
        const adrYoy = yoyChange(periodAdr ?? 0, periodAdr != null ? priorAdr : null);
        const baseline = displayOccTarget;
        const occVariancePts = occ != null && baseline != null ? occ - baseline : null;

        const adr = periodAdr;
        const adrTarget = displayAdrTarget;
        const adrVariance = adr != null && adrTarget != null ? adr - adrTarget : null;

        // The status judges the two together, as revenue per available night.
        // They trade against each other — a higher rate sells fewer nights — so
        // holding each to its own number calls a property behind for the very
        // move that put it ahead. Revenue per available night is the figure
        // neither lever can flatter on its own: raising the rate only helps
        // while it costs fewer nights than it is worth. The plan stays a
        // product of the two targets, which is how a plan is expressed, and is
        // in the same unit as the actual.
        const revpar = periodRevpar;
        const planRevpar = baseline != null && adrTarget != null ? (baseline / 100) * adrTarget : null;
        const revparPct = revpar != null && planRevpar != null && planRevpar > 0
          ? ((revpar - planRevpar) / planRevpar) * 100 : null;
        // A year that has not started is not behind on occupancy either: what
        // it holds is what is sold so far, against a season nobody has run yet.
        const status = ahead
          ? { label: 'On the books', color: 'text-slate-400' }
          : pacingStatus(revparPct);

        return (
          <div className="px-5 py-4">
            {editingOccTarget ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 whitespace-nowrap">Occupancy baseline</span>
                <input type="number" value={occTargetInput} onChange={e => setOccTargetInput(e.target.value)}
                  onBlur={saveOccTarget} onKeyDown={e => e.key === 'Enter' && saveOccTarget()}
                  className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-1.5" placeholder="70" autoFocus />
                <span className="text-sm text-slate-400">%</span>
                <button onMouseDown={e => e.preventDefault()} onClick={() => setEditingOccTarget(false)} className="text-slate-300 hover:text-slate-500">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : editingAdrTarget && derivedAdrTarget == null ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 whitespace-nowrap">Daily rate target</span>
                <span className="text-sm text-slate-400">$</span>
                <input type="number" value={adrTargetInput} onChange={e => setAdrTargetInput(e.target.value)}
                  onBlur={saveAdrTarget} onKeyDown={e => e.key === 'Enter' && saveAdrTarget()}
                  className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-1.5" placeholder="225" autoFocus />
                <button onMouseDown={e => e.preventDefault()} onClick={() => setEditingAdrTarget(false)} className="text-slate-300 hover:text-slate-500">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <>
                {/* The two levers, each against what it is held to, and then the
                    verdict on the pair. Each lever keeps the pencil that sets
                    its own target. */}
                <div className="flex items-start gap-4 sm:gap-6">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] text-slate-400 uppercase tracking-wide font-semibold">Occupancy</p>
                      <button
                        onClick={() => { setOccTargetInput(String(settings?.targetOccupancyPct ?? '')); setEditingOccTarget(true); }}
                        className="text-slate-300 hover:text-slate-500 transition-colors shrink-0 -mt-0.5"
                        title="Override occupancy baseline">
                        <Pencil className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-xl font-bold text-slate-900 leading-tight mt-0.5">
                      {occ != null ? `${occ.toFixed(1)}%` : '—'}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {occVariancePts != null && baseline != null ? (
                        <>
                          <span className={occVariancePts >= 0 ? 'text-emerald-600' : 'text-slate-500'}>
                            {occVariancePts >= 0 ? '+' : '−'}{Math.abs(occVariancePts).toFixed(1)} pts
                          </span>
                          {` vs ${baseline.toFixed(1)}% baseline`}
                        </>
                      ) : 'no baseline set'}
                    </p>
                    {/* In points, not percent: 62% against 55% is up seven
                        points, and calling it up 12.7% overstates the move. */}
                    {occYoy && (
                      <p
                        className={`text-[11px] truncate ${occYoy.color}`}
                        title={`${priorOccActual?.toFixed(1)}% over the same months last year`}
                      >
                        {occYoy.label}
                      </p>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 border-l border-slate-100 pl-4 sm:pl-6">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] text-slate-400 uppercase tracking-wide font-semibold">Daily Rate (ADR)</p>
                      {/* With a revenue target set the rate plan is derived from
                          it, so there is nothing here to type. */}
                      {derivedAdrTarget == null && (
                        <button
                          onClick={() => { setAdrTargetInput(String(settings?.targetAdr ?? '')); setEditingAdrTarget(true); }}
                          className="text-slate-300 hover:text-slate-500 transition-colors shrink-0 -mt-0.5"
                          title="Set daily rate target">
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <p className="text-xl font-bold text-slate-900 leading-tight mt-0.5">
                      {adr != null ? `${fmt(adr)}` : '—'}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {adrVariance != null && adrTarget != null ? (
                        <>
                          <span className={adrVariance >= 0 ? 'text-emerald-600' : 'text-slate-500'}>
                            {adrVariance >= 0 ? '+' : '−'}{fmt(Math.abs(adrVariance))}
                          </span>
                          {` vs ${fmt(adrTarget)} plan`}
                        </>
                      ) : adr != null ? 'no rate plan set' : `no nights sold · ${periodLabel}`}
                    </p>
                    {adrYoy && (
                      <p
                        className={`text-[11px] truncate ${adrYoy.color}`}
                        title={`${fmt(priorAdr ?? 0)} a night over the same months last year`}
                      >
                        {adrYoy.label}
                      </p>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 border-l border-slate-100 pl-4 sm:pl-6">
                    <p className="text-[11px] text-slate-400 uppercase tracking-wide font-semibold flex items-center gap-1">
                      Status
                      <InfoTip label="How the two are judged together" align="right">
                        Occupancy and rate are read as one figure — revenue per available night, occupancy ×
                        rate. A higher rate on fewer nights can still beat the plan, and a full calendar at a
                        cut rate can still miss it, so neither lever is held to its own number alone.
                      </InfoTip>
                    </p>
                    <p className={`text-xl font-bold leading-tight mt-0.5 ${status.color}`}>{status.label}</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {revpar != null && planRevpar != null
                        ? `${fmt(revpar)} of ${fmt(planRevpar)} per night available`
                        : `baseline · ${occBaselineLabel}`}
                    </p>
                  </div>
                </div>

                {revpar != null && planRevpar != null && planRevpar > 0 && (
                  <div className="w-full bg-slate-100 rounded-full h-1 mt-3.5">
                    <div className={`h-1 rounded-full transition-all ${status.color === 'text-emerald-600' ? 'bg-emerald-500' : 'bg-red-400'}`}
                      style={{ width: `${Math.min(100, Math.max(0, (revpar / planRevpar) * 100))}%` }} />
                  </div>
                )}
              </>
            )}
          </div>
        );
      })()}

        <div className="border-t border-slate-100">
      {/* ── Pricing & Occupancy chart ── */}
      {hasData && (
        <div className="px-5 py-4">
          <div className="flex items-center justify-between mb-1">
            <p className="text-xs font-medium text-slate-500 mb-3 flex items-center gap-1.5">
              Occupancy
              <InfoTip label="How to read this chart">
                {period === 'month'
                  ? `Which nights sold and what they sold for; gaps are open nights.${displayAdrTarget != null ? ` The dashed line is the ${fmt(displayAdrTarget)} target rate.` : ''}`
                  : `Bars are occupancy, faded where they are confirmed bookings rather than nights already stayed. The line is the rate per night.${targetOcc != null ? ` The dashed line is the ${targetOcc.toFixed(1)}% baseline.` : ''}`}
              </InfoTip>
            </p>
            {/* Year to date is today's measure, and there is no to-date in a
                year that has not begun — it read "YTD 0.0% (−62.2pts vs
                target)" over next summer's bookings. */}
            {targetOcc != null && !ahead && (
              <span className={`text-xs font-semibold px-2 py-1 rounded-lg ${perfColor(occVariance ?? 0, occVariance != null ? Math.abs(occVariance) : null, true)}`}>
                YTD {ytdOccupancy.toFixed(1)}% {occVariance != null ? `(${occVariance >= 0 ? '+' : ''}${occVariance.toFixed(1)}pts vs target)` : ''}
              </span>
            )}
          </div>
          {(() => {
            const cals = periodMonths.map(({ year: y, mi }) =>
              monthCalendar(allStays, `${y}-${String(mi + 1).padStart(2, '0')}`));
            const v = vacancyAcross(cals, todayStr);
            if (v.lostNights === 0 && v.openNights === 0) return null;
            return (
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 mb-4 text-sm">
                {v.lostNights > 0 && (
                  <p className="text-slate-600">
                    <span className="font-semibold text-slate-900">
                      {v.lost != null ? fmt(v.lost) : '—'}
                    </span>
                    {' lost to vacancy'}
                    <span className="text-slate-400">
                      {` · ${v.lostNights} night${v.lostNights !== 1 ? 's' : ''} gone`}
                    </span>
                  </p>
                )}
                {v.openNights > 0 && (
                  <p className="text-slate-600">
                    <span className="font-semibold text-slate-900">
                      {v.open != null ? fmt(v.open) : '—'}
                    </span>
                    {' still to sell'}
                    <span className="text-slate-400">
                      {` · ${v.openNights} night${v.openNights !== 1 ? 's' : ''} open`}
                    </span>
                  </p>
                )}
                <InfoTip label="How these are worked out">
                  Empty nights priced at what this window&apos;s sold nights went for
                  {v.adr != null ? `, ${fmt(v.adr)} a night` : ''}. Nights already past are
                  gone; nights from today on are still inventory, which is why they are
                  counted apart. Treat the lost figure as a ceiling rather than money you
                  would have banked — filling a calendar usually means discounting to do it,
                  so the last night sold is rarely worth as much as the first.
                </InfoTip>
              </div>
            );
          })()}

          {/* One calendar per month in the window. A month on its own gets
              the full grid with each night's rate on it; a longer window gets
              the same grid shrunk, which still reads, because what is being
              read is the pattern of sold and open nights rather than a value. */}
          <div className={periodMonths.length > 1
            ? 'grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-5'
            : 'max-w-md'}>
            {periodMonths.map(({ year: y, mi }) => (
              <OccupancyCalendar
                key={`${y}-${mi}`}
                month={`${y}-${String(mi + 1).padStart(2, '0')}`}
                stays={allStays}
                today={todayStr}
                hrefForStay={stay => (stay.id ? `/bookings?booking=${encodeURIComponent(stay.id)}` : null)}
                compact={periodMonths.length > 1}
                fmt={fmt}
              />
            ))}
          </div>
        </div>
      )}
        </div>
      </section>


      {/* ── Hidden when a month is drilled into ── */}
      {hasData && !selMonth && (
        <>
          {/* The year-to-date P&L and the platform split used to sit here as two
              bare tables, in a page that is otherwise sections of tiles. The
              Income Statement tab already presents both, over any period and
              with a CSV export, so they live there and this points at them. */}
          <p className="text-xs text-slate-400 mb-8">
            Full profit &amp; loss and revenue by platform live in the{' '}
            <a href="/income-statement" className="text-slate-500 hover:text-slate-700 underline underline-offset-2">
              Income Statement
            </a>.
          </p>
        </>
      )}

      {/* ── Selected month detail — stacked ── */}
      {selMonth && (
        <div className="space-y-6 mb-8">
          {/* Header with clear button */}
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-800">
              {MONTHS_LONG[selChartMonth!.mi]} {selChartMonth!.year}
            </h2>
            <button
              onClick={() => setSelectedMonth(null)}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-600 border border-slate-200 rounded-lg px-2 py-1"
            >
              <X className="w-3 h-3" /> Clear selection
            </button>
          </div>

          {/* P&L table */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <h3 className="font-semibold text-slate-700 mb-4 text-sm uppercase tracking-wide text-slate-400">Profit &amp; Loss</h3>
            <MonthPnL m={selMonth} fmt={fmt} />
          </div>

          {/* Platform breakdown */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <h3 className="font-semibold text-slate-700 mb-4 text-sm uppercase tracking-wide text-slate-400">Platform Breakdown</h3>
            <PlatformTable byPlatform={selMonth.byPlatform} totalRevenue={selMonth.grossRevenue} fmt={fmt} />
          </div>

          {/* Bookings table */}
          {selMonth.bookings.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100">
                <h3 className="text-sm uppercase tracking-wide text-slate-400 font-semibold">
                  Bookings — {selMonth.bookings.filter(b => b.income > 0).length} booking{selMonth.bookings.filter(b => b.income > 0).length !== 1 ? 's' : ''} · {selMonth.totalNights} nights · avg {selAvgStay?.toFixed(1)} nights/stay
                </h3>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
                    <th className="px-6 py-3 font-medium">Guest</th>
                    <th className="px-6 py-3 font-medium">Platform</th>
                    <th className="px-6 py-3 font-medium">Check-in</th>
                    <th className="px-6 py-3 font-medium">Check-out</th>
                    <th className="px-6 py-3 font-medium text-right">Nights</th>
                    <th className="px-6 py-3 font-medium text-right">Gross Revenue</th>
                    <th className="px-6 py-3 font-medium text-right">Net Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {selMonth.bookings.map(b => (
                    <tr key={b.id} className="border-b border-slate-50 hover:bg-slate-50">
                      <td className="px-6 py-3 font-medium text-slate-800">
                        {b.guestName ?? b.confirmationCode ?? 'Guest'}
                      </td>
                      <td className="px-6 py-3 capitalize text-slate-600">
                        {b.platform === 'booking' ? 'Booking.com' : b.platform}
                      </td>
                      <td className="px-6 py-3 text-slate-600">
                        {format(new Date(b.checkIn), 'MMM d')}
                      </td>
                      <td className="px-6 py-3 text-slate-600">
                        {format(new Date(b.checkOut), 'MMM d')}
                      </td>
                      <td className="px-6 py-3 text-right text-slate-600">{b.nights}</td>
                      <td className="px-6 py-3 text-right font-semibold text-slate-800">
                        {fmt(b.income)}
                      </td>
                      <td className="px-6 py-3 text-right text-emerald-700 font-medium">
                        {fmt(b.income - (b.platformFee ?? 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-sm">
                    <td colSpan={4} className="px-6 py-3 text-slate-700">Total</td>
                    <td className="px-6 py-3 text-right text-slate-700">{selMonth.totalNights}</td>
                    <td className="px-6 py-3 text-right text-slate-800">{fmt(selMonth.grossRevenue)}</td>
                    <td className="px-6 py-3 text-right text-emerald-700">{fmt(selMonth.netRevenue)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}

    </div>
  );
}
