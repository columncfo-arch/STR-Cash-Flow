'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, useCallback } from 'react';
import { ForecastYear, Settings, ForecastOverride } from '@/types';
import type { ForecastBasis } from '@/lib/forecastAggregate';
import { pacingStatus } from '@/lib/pacing';
import {
  breakEvenOccupancyPct, capRatePct, cashOnCashPct, dscr,
  equityGain, netAdr, noi, operatingExpenseRatioPct, readScale, SCALES, type Scale,
} from '@/lib/returns';
import MetricScale, { TONE_TEXT } from '@/components/MetricScale';
import PropertyTabs from '@/components/PropertyTabs';
import InfoTip from '@/components/InfoTip';
import { Pencil, X, Plus, Trash2, TrendingUp } from 'lucide-react';
import {
  ComposedChart, Bar, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Cell, ReferenceLine,
} from 'recharts';


type OverrideState = { revenue: string; expenses: string; piti: string };



type EnrichedRow = ForecastYear & { cumulative: number };

// ── KPI Card ─────────────────────────────────────────────────────────────────

interface KpiCardProps {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean | null;
  large?: boolean;
}
function KpiCard({ label, value, sub, positive, large }: KpiCardProps) {
  const color = positive === true ? 'text-emerald-600' : positive === false ? 'text-red-500' : 'text-slate-900';
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide mb-2">{label}</p>
      <p className={`font-bold ${large ? 'text-3xl' : 'text-2xl'} ${color}`}>{value}</p>
      {sub && <p className="text-xs text-slate-400 mt-1.5">{sub}</p>}
    </div>
  );
}

export default function ForecastPage() {
  const [rows, setRows] = useState<ForecastYear[]>([]);
  // Five years is what an owner can hold assumptions for with a straight face;
  // ten is there because a paydown curve says little over five.
  const [horizon, setHorizon] = useState<5 | 10>(5);
  // 'all' adds every unit together; otherwise the forecast is the one in view.
  // A property id, or 'all'. Empty until the first load says which unit the
  // switcher is on, so the page can open on that one and still offer the rest.
  const [propertyView, setPropertyView] = useState<string>('');
  const [properties, setProperties] = useState<{ id: string; name: string }[]>([]);
  const [basis, setBasis] = useState<ForecastBasis | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);

  const [editingYear, setEditingYear] = useState<number | null>(null);
  const [overrideDraft, setOverrideDraft] = useState<OverrideState>({ revenue: '', expenses: '', piti: '' });


  const [configOpen, setConfigOpen] = useState(false);
  /** Which reading of the projection the one chart is showing. */
  const [chartView, setChartView] = useState<'annual' | 'cumulative' | 'equity'>('annual');
  const [configDraft, setConfigDraft] = useState<Partial<Settings>>({});

  const rowSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overrideDraftRef = useRef(overrideDraft);
  overrideDraftRef.current = overrideDraft;
  const editingYearRef = useRef(editingYear);
  editingYearRef.current = editingYear;
  const configDraftRef = useRef<Partial<Settings>>({});
  configDraftRef.current = configDraft;

  const fmt = useCallback((n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: settings?.currency ?? 'USD',
      maximumFractionDigits: 0,
    }).format(n), [settings]);

  /**
   * Which unit a settings write lands on.
   *
   * The switcher moves the forecast between units, so everything this page
   * saves — a row override, a growth rate, the capital deployed — has to name
   * the unit it is for. Without that it wrote to whichever property the rest
   * of the app happened to be on, so editing an assumption while looking at
   * one unit changed another's.
   */
  const settingsUrl = (id: string) =>
    `/api/settings${id && id !== 'all' ? `?property=${encodeURIComponent(id)}` : ''}`;

  async function load() {
    const fr = await fetch(`/api/forecast?horizon=${horizon}${propertyView ? `&property=${encodeURIComponent(propertyView)}` : ''}`);
    const fd = await fr.json();
    setRows(fd.rows ?? []);
    setBasis(fd.basis ?? null);
    setProperties(fd.properties ?? []);
    if (!propertyView && fd.propertyId) setPropertyView(fd.propertyId);
    // The forecast call already read the settings of the unit it reported on.
    // Fetching them again unscoped returned a different property's, which is
    // how the page came to show one unit's rows against another's assumptions.
    if (fd.settings) {
      setSettings(fd.settings);
      setConfigDraft(fd.settings);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [horizon, propertyView]);

  // ── Row override (pencil edit) ──────────────────────────────────────────────

  function scheduleRowSave(year: number) {
    if (rowSaveTimerRef.current) clearTimeout(rowSaveTimerRef.current);
    rowSaveTimerRef.current = setTimeout(() => saveRowOverride(year), 200);
  }
  function cancelRowSave() {
    if (rowSaveTimerRef.current) { clearTimeout(rowSaveTimerRef.current); rowSaveTimerRef.current = null; }
  }

  function startEditRow(row: ForecastYear) {
    cancelRowSave();
    setEditingYear(row.year);
    setOverrideDraft({
      revenue: row.isManualRevenue ? String(row.grossRevenue) : '',
      expenses: row.isManualExpenses ? String(row.operatingExpenses) : '',
      piti: row.isManualPiti ? String(row.piti) : '',
    });
  }

  async function saveRowOverride(year: number) {
    if (!settings || editingYearRef.current !== year) return;
    const draft = overrideDraftRef.current;
    const existing = settings.forecastOverrides ?? {};
    const prev = existing[String(year)] ?? {};
    const entry: ForecastOverride = { ...prev };
    if (draft.revenue !== '') entry.revenue = parseFloat(draft.revenue) || 0;
    else delete entry.revenue;
    if (draft.expenses !== '') entry.expenses = parseFloat(draft.expenses) || 0;
    else delete entry.expenses;
    if (draft.piti !== '') entry.piti = parseFloat(draft.piti) || 0;
    else delete entry.piti;

    const next: Settings = { ...settings, forecastOverrides: { ...existing, [String(year)]: entry } };
    await fetch(settingsUrl(propertyView), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    setEditingYear(null);
    await load();
  }

  async function clearRowOverride(year: number) {
    if (!settings) return;
    const existing = { ...(settings.forecastOverrides ?? {}) };
    delete existing[String(year)];
    const next: Settings = { ...settings, forecastOverrides: existing };
    await fetch(settingsUrl(propertyView), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    await load();
  }

  // ── Forecast Settings ───────────────────────────────────────────────────────

  async function saveConfig() {
    if (!settings) return;
    const next: Settings = { ...settings, ...configDraftRef.current };
    await fetch(settingsUrl(propertyView), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    setSettings(next);
    await load();
  }

  async function saveConfigWith(patch: Partial<Settings>) {
    if (!settings) return;
    const next: Settings = { ...settings, ...configDraftRef.current, ...patch };
    setConfigDraft(d => ({ ...d, ...patch }));
    await fetch(settingsUrl(propertyView), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    setSettings(next);
    await load();
  }

  // ── Derived ─────────────────────────────────────────────────────────────────

  const currentYear = new Date().getFullYear();
  const growthByYear: Record<string, number> = configDraft.forecastGrowthByYear ?? {};

  // Enrich each row with running cumulative cash flow
  let running = 0;
  const enriched: EnrichedRow[] = rows.map(r => {
    running += r.netIncome;
    return { ...r, cumulative: running };
  });

  // Split index for chart: last non-forecast row
  const lastActualIdx = enriched.reduce((best, r, i) => r.type !== 'forecast' ? i : best, -1);

  const actualRows = enriched.filter(r => r.type !== 'forecast');
  const forecastRows = enriched.filter(r => r.type === 'forecast');
  const currentYearRow = enriched.find(r => r.year === currentYear);
  const finalRow = enriched[enriched.length - 1];

  const cashToDate = actualRows.reduce((s, r) => s + r.netIncome, 0);
  const projectedCash = forecastRows.reduce((s, r) => s + r.netIncome, 0);

  // Wealth chart: split into actual (solid) vs forecast (lighter, dashed)
  const wealthData = enriched.map((r, i) => ({
    year: String(r.year),
    actual:   i <= lastActualIdx ? r.cumulative : null,
    forecast: i >= lastActualIdx ? r.cumulative : null,
  }));

  // Annual cash flow bars
  const annualData = enriched.map(r => ({
    year: String(r.year),
    cashFlow: r.netIncome,
    isForecast: r.type === 'forecast',
  }));

  const hasData = enriched.length > 0;
  const isPortfolio = propertyView === 'all' && properties.length > 1;
  /** The unit's own Setup tab, where the loan is described. Null across a portfolio. */
  const setupHref = !isPortfolio && propertyView && propertyView !== 'all'
    ? `/properties/${propertyView}` : null;

  // ── Equity / Amortization ─────────────────────────────────────────────────
  const propertyValue = basis?.propertyValue ?? 0;
  const loanBalance = basis?.loanBalance ?? 0;
  const loanStructure = settings?.loanStructure ?? 'fixed';
  const appreciationPct = isPortfolio
    ? (basis?.appreciationPct ?? 0)
    : (configDraft.propertyAppreciationPct ?? settings?.propertyAppreciationPct ?? 0);
  const hasEquityData = propertyValue > 0 && loanBalance > 0;

  // The schedule lives in lib/mortgage, where the income statement reads it too —
  // the same loan should not amortise two different ways on two pages.
  // Amortisation is summed by the API across however many loans there are,
  // which a single Settings object cannot represent
  const projectedBalance = (yearsFromNow: number) =>
    hasEquityData ? (basis?.balanceAfter[yearsFromNow] ?? basis?.loanBalance ?? 0) : 0;

  const equityData = hasEquityData ? enriched.map(row => {
    const yearsFromNow = row.year - currentYear;
    const loanBal = projectedBalance(yearsFromNow);
    const propValue = propertyValue * Math.pow(1 + appreciationPct / 100, yearsFromNow);
    return {
      year: String(row.year),
      propValue: Math.round(propValue),
      loanBal: Math.round(loanBal),
      equity: Math.round(propValue - loanBal),
      isForecast: row.type === 'forecast',
    };
  }) : [];

  const currentEquity = hasEquityData ? propertyValue - loanBalance : 0;
  const finalEquity = equityData.length > 0 ? equityData[equityData.length - 1].equity : 0;
  const totalWealth = finalEquity + (finalRow?.cumulative ?? 0);

  // ── Capital, over the horizon ─────────────────────────────────────────────
  // When what was put in comes back, and whether the whole thing beats the
  // alternative the owner would otherwise have bought. Both are questions
  // about wealth rather than about a year, so they read beside the equity
  // figures further down rather than above the returns.

  const deployedCapital = basis?.capitalDeployed ?? 0;
  const benchmarkPct = basis?.benchmarkPct ?? 8;

  // Payback: first year total value returned (equity gained since today plus
  // cumulative cash flow) covers the capital put in.
  const paybackYear = (() => {
    if (deployedCapital <= 0) return null;
    for (const row of enriched) {
      const eq = equityData.find(e => e.year === String(row.year));
      const equityGain = eq ? eq.equity - currentEquity : 0;
      if (equityGain + row.cumulative >= deployedCapital) return row;
    }
    return null;
  })();
  // A "turns positive in 2024" once sat here, on a page shown in 2026: it
  // searched the whole series for the first profitable year and found one in
  // the past. The strip it served is gone, and so is the search.

  // Annualised total return, compared against the benchmark.
  const forecastYearSpan = finalRow && enriched.length > 0
    ? Math.max(1, finalRow.year - enriched[0].year + 1)
    : 1;
  const totalReturnAtEnd = deployedCapital > 0
    ? (finalEquity - currentEquity) + (finalRow?.cumulative ?? 0)
    : 0;
  // CAGR on deployed capital over the forecast span
  const annualisedReturnPct = deployedCapital > 0 && totalReturnAtEnd > -deployedCapital
    ? (Math.pow((deployedCapital + totalReturnAtEnd) / deployedCapital, 1 / forecastYearSpan) - 1) * 100
    : null;
  const benchmarkVariancePct = annualisedReturnPct != null
    ? annualisedReturnPct - benchmarkPct
    : null;
  const returnStatus = pacingStatus(benchmarkVariancePct);

  // ── What the money in the property is earning ─────────────────────────────
  // Cash flow says whether the year paid its way. These say what the asset
  // yields however it was financed, what the cash put in is earning, and
  // whether the income covers the loan by enough to refinance it.
  //
  // The split of the payment is the whole game: tax and insurance live inside
  // PITI here, and net operating income is after them but before debt service.
  // Both figures are separated per unit and then summed, because tax, insurance
  // and interest cannot be pulled apart from a total payment after the fact
  const annualEscrow = basis?.annualEscrow ?? null;
  const annualDebtService = basis?.annualDebtService ?? 0;

  /**
   * What the property has not been told, and what that forbids saying.
   *
   * A missing input is not a zero. A unit with a balance and no rate has a
   * mortgage nobody has described, not a free one, and reporting its
   * break-even at 0% or calling the return strong is worse than reporting
   * nothing: the figures look like good news. So each gap withholds exactly
   * the tiles it invalidates, and the page says which field closes it.
   */
  const gaps = basis?.gaps ?? { loanDetail: 0, payment: 0, value: 0, units: 0 };
  // The payment is the whole of what the property costs to carry. Without it
  // every cash figure is overstated by the mortgage.
  const paymentUnknown = gaps.payment > 0;
  // Interest, principal and escrow all come out of the loan's own schedule.
  const loanDetailUnknown = gaps.loanDetail > 0;
  const ofUnits = (n: number) => (gaps.units > 1 ? ` on ${n} of ${gaps.units} units` : '');

  const returnsRow = currentYearRow ?? finalRow;
  const returnsNoi = returnsRow ? noi({
    grossRevenue: returnsRow.grossRevenue,
    platformFees: returnsRow.platformFees,
    operatingExpenses: returnsRow.operatingExpenses,
    taxesInsurance: annualEscrow,
  }) : null;
  const returnsCosts = returnsRow ? {
    grossRevenue: returnsRow.grossRevenue,
    platformFees: returnsRow.platformFees,
    operatingExpenses: returnsRow.operatingExpenses,
    taxesInsurance: annualEscrow,
  } : null;
  const capRate = capRatePct(returnsNoi, propertyValue);
  const oer = returnsCosts ? operatingExpenseRatioPct(returnsCosts) : null;

  // What a night brings in, net of the platform's cut. The blended year takes
  // its revenue from the part that has actually happened, because its nights
  // only cover that part — a full year of revenue over ten months of nights
  // would read as a far better rate than the property gets.
  const nightsSold = returnsRow?.totalNights ?? 0;
  const revenueForRate = returnsRow?.blended
    ? (returnsRow.ytdGross ?? 0) - (returnsRow.ytdPlatformFees ?? 0)
    : (returnsRow?.grossRevenue ?? 0) - (returnsRow?.platformFees ?? 0);
  const ratePerNight = netAdr(revenueForRate, nightsSold);
  // Both of these are the mortgage measured against something. With no
  // payment recorded they would report a property that costs nothing to hold.
  const breakEven = paymentUnknown ? null : breakEvenOccupancyPct(
    (returnsRow?.operatingExpenses ?? 0) + (returnsRow?.piti ?? 0),
    ratePerNight,
  );
  const occupancyNow = nightsSold > 0 ? (nightsSold / 365) * 100 : null;
  const coc = paymentUnknown ? null : cashOnCashPct(returnsRow?.netIncome ?? 0, deployedCapital);
  const coverage = dscr(returnsNoi, annualDebtService);

  // Equity gained over the horizon, split into the half that is contractual and
  // the half that is a forecast about a market nobody controls
  const horizonEquity = hasEquityData && equityData.length > 0
    ? equityGain(
      { value: propertyValue, owed: loanBalance },
      {
        value: equityData[equityData.length - 1].propValue,
        owed: equityData[equityData.length - 1].loanBal,
      },
    )
    : null;


  return (
    <div className="max-w-5xl mx-auto">

      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {isPortfolio ? 'Portfolio Forecast' : 'Long Term Forecast'}
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            {isPortfolio && `${properties.length} properties · `}
            {actualRows.length > 0
              ? `${actualRows.length} year${actualRows.length !== 1 ? 's' : ''} of actuals · ${forecastRows.length}-year projection`
              : `${forecastRows.length}-year projection`}
          </p>
        </div>
        <div className="flex items-center gap-2">
        {/* Every unit by name, not just the one the switcher is on: the page
            is about comparing them, and a second property used to be
            reachable only by leaving it. */}
        {properties.length > 1 && (
          <PropertyTabs properties={properties} value={propertyView} onChange={setPropertyView} includeAll />
        )}
        {/* A setting belongs to one unit, so there is nothing for it to write
            to while every unit is on screen */}
        {!isPortfolio && (
        <button
          onClick={() => setConfigOpen(o => !o)}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm border transition-colors ${
            configOpen ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          Forecast Settings
        </button>
        )}
        </div>
      </div>

      {/* ── Config panel ── */}
      {configOpen && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm mb-6">
          <h2 className="font-semibold text-slate-800 mb-4">Forecast Configuration</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            <div>
              <label className="text-xs text-slate-500 block mb-1">Default YoY Growth Rate (fallback)</label>
              <div className="flex items-center gap-3">
                <input type="range" min="-50" max="100" step="1"
                  value={configDraft.forecastGrowthPct ?? 0}
                  onChange={e => setConfigDraft(d => ({ ...d, forecastGrowthPct: parseFloat(e.target.value) }))}
                  onMouseUp={saveConfig}
                  onTouchEnd={saveConfig}
                  className="flex-1" />
                <span className={`text-sm font-semibold w-14 text-right ${
                  (configDraft.forecastGrowthPct ?? 0) > 0 ? 'text-emerald-600' :
                  (configDraft.forecastGrowthPct ?? 0) < 0 ? 'text-red-500' : 'text-slate-600'
                }`}>
                  {(configDraft.forecastGrowthPct ?? 0) > 0 ? '+' : ''}{configDraft.forecastGrowthPct ?? 0}%
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">Applied to both revenue and expenses when no year-specific rate is set.</p>
            </div>
            <div>
              <label className="text-xs text-slate-500 block mb-1">Vacancy / Unbooked Rate (%)</label>
              <div className="flex items-center gap-3">
                <input type="range" min="0" max="50" step="1"
                  value={configDraft.vacancyRate ?? 0}
                  onChange={e => setConfigDraft(d => ({ ...d, vacancyRate: parseFloat(e.target.value) }))}
                  onMouseUp={saveConfig}
                  onTouchEnd={saveConfig}
                  className="flex-1" />
                <span className="text-sm font-semibold w-14 text-right text-slate-600">{configDraft.vacancyRate ?? 0}%</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">Informational — expected % of nights that go unbooked.</p>
            </div>
          </div>

          <div className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-600">Year-Specific Growth Rates</label>
              <button
                onClick={() => {
                  const nextYear = String(currentYear + 1);
                  if (growthByYear[nextYear] !== undefined) return;
                  setConfigDraft(d => ({ ...d, forecastGrowthByYear: { ...growthByYear, [nextYear]: 0 } }));
                }}
                className="flex items-center gap-1 text-xs text-emerald-600 hover:text-emerald-700"
              >
                <Plus className="w-3 h-3" /> Add Year
              </button>
            </div>
            {Object.keys(growthByYear).length === 0 && (
              <p className="text-xs text-slate-400">No year-specific rates — using default above.</p>
            )}
            <div className="space-y-2">
              {Object.entries(growthByYear).sort(([a], [b]) => a.localeCompare(b)).map(([yr, pct]) => (
                <div key={yr} className="flex items-center gap-3">
                  <input type="number" value={yr}
                    onChange={e => {
                      const next = { ...growthByYear };
                      delete next[yr];
                      next[e.target.value] = pct;
                      setConfigDraft(d => ({ ...d, forecastGrowthByYear: next }));
                    }}
                    onBlur={saveConfig}
                    className="w-20 text-sm border border-slate-200 rounded-lg px-2 py-1.5" />
                  <input type="range" min="-50" max="100" step="1" value={pct}
                    onChange={e => setConfigDraft(d => ({
                      ...d, forecastGrowthByYear: { ...growthByYear, [yr]: parseFloat(e.target.value) },
                    }))}
                    onMouseUp={saveConfig}
                    onTouchEnd={saveConfig}
                    className="flex-1" />
                  <span className={`text-sm font-semibold w-14 text-right ${pct > 0 ? 'text-emerald-600' : pct < 0 ? 'text-red-500' : 'text-slate-600'}`}>
                    {pct > 0 ? '+' : ''}{pct}%
                  </span>
                  <button onClick={() => {
                    const next = { ...growthByYear };
                    delete next[yr];
                    saveConfigWith({ forecastGrowthByYear: next });
                  }} className="text-slate-400 hover:text-red-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 mb-5">
            <h3 className="text-xs font-medium text-slate-600 mb-3">Initial Investment</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="text-xs text-slate-500 block mb-1">Owned from (month)</label>
                <input
                  type="month"
                  value={configDraft.ownedFrom ?? ''}
                  onChange={e => setConfigDraft(d => ({
                    ...d, ownedFrom: e.target.value || undefined,
                  }))}
                  onBlur={saveConfig}
                  className="w-full text-sm border border-slate-200 rounded-lg px-3 py-1.5"
                />
                <p className="text-xs text-slate-400 mt-1">
                  The first month the mortgage was owed. Before it, no PITI is charged —
                  a unit bought part-way through a year otherwise carries payments it never
                  made, and the whole of that lands on cash flow. Leave empty if you have
                  owned it throughout.
                </p>
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1">Total Capital Deployed ($)</label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-slate-400">$</span>
                  <input
                    type="number"
                    value={configDraft.totalCapitalDeployed ?? ''}
                    onChange={e => setConfigDraft(d => ({
                      ...d, totalCapitalDeployed: e.target.value === '' ? undefined : parseFloat(e.target.value),
                    }))}
                    onBlur={saveConfig}
                    className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-1.5"
                    placeholder="210000"
                    min="0"
                  />
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Everything you put in: down payment, closing costs and renovation. Payback and
                  return are measured against this.
                </p>
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1">Of which renovation / startup ($)</label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-slate-400">$</span>
                  <input
                    type="number"
                    value={configDraft.renovationCosts ?? ''}
                    onChange={e => setConfigDraft(d => ({
                      ...d, renovationCosts: e.target.value === '' ? undefined : parseFloat(e.target.value),
                    }))}
                    onBlur={saveConfig}
                    className="flex-1 text-sm border border-slate-200 rounded-lg px-3 py-1.5"
                    placeholder="35000"
                    min="0"
                  />
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Optional. Splits the capital stack into down payment vs renovation — it is part of
                  the total above, not added to it.
                </p>
                {(configDraft.totalCapitalDeployed ?? 0) > 0 &&
                 (configDraft.renovationCosts ?? 0) > (configDraft.totalCapitalDeployed ?? 0) && (
                  <p className="text-xs text-red-600 mt-1">
                    Renovation exceeds total capital — the down payment would be negative.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 mb-5">
            <h3 className="text-xs font-medium text-slate-600 mb-3">Equity Projection Settings</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="text-xs text-slate-500 block mb-1">Property Appreciation Rate (%/yr)</label>
                <div className="flex items-center gap-3">
                  <input type="range" min="0" max="15" step="0.5"
                    value={configDraft.propertyAppreciationPct ?? 0}
                    onChange={e => setConfigDraft(d => ({ ...d, propertyAppreciationPct: parseFloat(e.target.value) }))}
                    onMouseUp={saveConfig}
                    onTouchEnd={saveConfig}
                    className="flex-1" />
                  <span className={`text-sm font-semibold w-14 text-right ${
                    (configDraft.propertyAppreciationPct ?? 0) > 0 ? 'text-emerald-600' : 'text-slate-600'
                  }`}>
                    {configDraft.propertyAppreciationPct ?? 0}%
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">Annual property value growth used in equity projection.</p>
              </div>
              <div>
                <label className="text-xs text-slate-500 block mb-1">Benchmark Return (%/yr)</label>
                <div className="flex items-center gap-3">
                  <input type="range" min="0" max="20" step="0.5"
                    value={configDraft.benchmarkReturnPct ?? 8}
                    onChange={e => setConfigDraft(d => ({ ...d, benchmarkReturnPct: parseFloat(e.target.value) }))}
                    onMouseUp={saveConfig}
                    onTouchEnd={saveConfig}
                    className="flex-1" />
                  <span className="text-sm font-semibold w-14 text-right text-slate-600">
                    {configDraft.benchmarkReturnPct ?? 8}%
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  What your capital would earn elsewhere. The status strip reads On Track only if the
                  property beats this.
                </p>
              </div>
              <div className="flex items-start gap-2 pt-4">
                <div className="text-xs text-slate-400 leading-relaxed">
                  Loan term, APR, loan structure, and remaining principal are configured in{' '}
                  <a href="/optimization" className="text-emerald-600 hover:underline">Optimization → PITI Analysis</a>.
                  {settings?.loanTermYears && (
                    <span className="block mt-1 text-slate-500">
                      Current: {settings.loanTermYears} yr · {settings.mortgageRate ?? 0}% APR
                      {settings.loanStructure && settings.loanStructure !== 'fixed' && (
                        <span> · {settings.loanStructure === 'arm' ? 'ARM' : 'Interest-Only'}</span>
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* ── What the money in it is earning ──
          Cash flow says whether a year paid its way. These say what the
          asset yields however it was financed, what the cash put in is
          earning, and whether the income covers the loan. */}
      {hasData && (
        <section className="bg-white border border-slate-200 rounded-xl shadow-sm mb-6 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs uppercase tracking-wide text-slate-900 font-semibold">
              Returns · {returnsRow?.year ?? currentYear}
            </h2>
            <div className="flex items-center gap-1.5">
              {([5, 10] as const).map(h => (
                <button
                  key={h}
                  onClick={() => setHorizon(h)}
                  aria-pressed={horizon === h}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    horizon === h
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {h}-year
                </button>
              ))}
            </div>
          </div>
          {/* What is missing, once, where it can be acted on.
              These figures are all built out of the loan, and each tile used
              to explain its own absence in its own words — so a property with
              a mortgage nobody had described showed "no loan recorded" beside
              an equity figure that plainly knew the balance. One line names
              the fields and goes to the page that holds them. */}
          {(loanDetailUnknown || paymentUnknown) && (
            <div className="mx-5 mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-xs text-amber-900">
                <span className="font-semibold">
                  {[
                    paymentUnknown && `the monthly payment${ofUnits(gaps.payment)}`,
                    loanDetailUnknown && `the loan rate and term${ofUnits(gaps.loanDetail)}`,
                  ].filter(Boolean).join(' and ')}
                </span>
                {' '}
                {loanDetailUnknown && paymentUnknown ? 'are' : 'is'} not recorded, so the figures that depend on
                {' '}{loanDetailUnknown && paymentUnknown ? 'them' : 'it'} are left blank rather than guessed.
                {' '}
                {setupHref
                  ? <Link href={setupHref} className="font-medium underline hover:no-underline">Set {loanDetailUnknown && paymentUnknown ? 'them' : 'it'} under Mortgage on the property&rsquo;s Setup tab</Link>
                  : <>Set {loanDetailUnknown && paymentUnknown ? 'them' : 'it'} under Mortgage on each property&rsquo;s Setup tab</>}.
              </p>
            </div>
          )}
          {/* Six dashes under six different explanations is a wall, not a
              readout. Until the property has been set up enough to compute
              any of them, say the one thing that is true and where to fix
              it. */}
          {capRate == null && coc == null && coverage == null && oer == null
            && breakEven == null && !horizonEquity ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm text-slate-600 font-medium mb-1">Nothing to measure the return on yet</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                These read what the property is worth, what is owed on it and what you put in. Enter them on
                the{' '}
                <Link href={setupHref ?? '/properties'} className="text-emerald-600 hover:underline">property&rsquo;s Setup tab</Link>
                {' '}— the loan balance, rate and term under Mortgage, the value under Asset — and the capital
                deployed under Forecast Settings above.
              </p>
            </div>
          ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3">
            <ReturnTile
              label="Cap Rate"
              value={capRate != null ? `${capRate.toFixed(1)}%` : '—'}
              sub={returnsNoi != null ? `${fmt(returnsNoi)} NOI`
                : loanDetailUnknown ? `loan rate and term missing${ofUnits(gaps.loanDetail)}`
                : 'needs the loan or escrow detail'}
              scale={SCALES.capRate}
              reading={capRate}
              tip="Net operating income over what the property is worth — after operating costs, property tax and insurance, but before the mortgage. It ignores how the place was financed, which is what makes it the figure to compare against other buildings. Market rates are quoted net of management; running it yourself and taking no fee makes this read a little high. The scale is a general guide — cap rates are set by the local market more than by the building, so 5% is respectable in one city and poor in another."
            />
            <ReturnTile
              label="Cash on Cash"
              value={coc != null ? `${coc.toFixed(1)}%` : '—'}
              sub={paymentUnknown ? `monthly payment missing${ofUnits(gaps.payment)}`
                : deployedCapital > 0 ? `on ${fmt(deployedCapital)} invested` : 'set capital deployed'}
              scale={SCALES.cashOnCash}
              reading={coc}
              tip="This year's cash flow over the cash actually put in. Unlike cap rate it knows about the mortgage, so it is the one that answers what your money is earning."
            />
            <ReturnTile
              label="Debt Coverage"
              value={coverage != null ? `${coverage.toFixed(2)}×` : '—'}
              sub={annualDebtService > 0 ? `${fmt(annualDebtService)} of principal & interest`
                : loanDetailUnknown ? `loan rate and term missing${ofUnits(gaps.loanDetail)}`
                : 'no loan recorded'}
              scale={SCALES.coverage}
              reading={coverage}
              tip="Net operating income over the principal and interest due — the figure a lender asks for when you refinance. Below 1.00 the property does not cover its own loan; most want 1.20 or better on a short let."
            />
            <ReturnTile
              label="Operating Cost Ratio"
              value={oer != null ? `${oer.toFixed(0)}%` : '—'}
              sub={oer != null ? `${(100 - oer).toFixed(0)}% reaches NOI`
                : loanDetailUnknown ? `loan rate and term missing${ofUnits(gaps.loanDetail)}`
                : 'needs the loan or escrow detail'}
              scale={SCALES.operatingCost}
              reading={oer}
              tip="Everything it takes to run the place — platform fees, operating costs, property tax and insurance — as a share of what guests paid. The mortgage is left out, being a financing decision rather than a cost of operating, so what this does not take is exactly the NOI margin. Published short-let benchmarks usually quote this without platform fees; these are in it."
            />
            <ReturnTile
              label="Break-even Occupancy"
              value={breakEven != null ? `${breakEven.toFixed(0)}%` : '—'}
              sub={paymentUnknown ? `monthly payment missing${ofUnits(gaps.payment)}`
                : breakEven == null ? 'needs nights sold and a rate'
                : occupancyNow == null ? `at ${fmt(ratePerNight ?? 0)}/night`
                : occupancyNow >= breakEven
                  ? `running at ${occupancyNow.toFixed(0)}% — covered`
                  : `running at ${occupancyNow.toFixed(0)}% — ${(breakEven - occupancyNow).toFixed(0)} pts short`}
              scale={SCALES.breakEven}
              reading={breakEven}
              tip="The occupancy that covers everything, mortgage included, at the rate a night is currently bringing in net of platform fees. Above it the year is in profit; below it the year is funded from somewhere else. Cleaning rises with bookings, so a property well below this will find the real figure a little higher once the extra turnovers are paid for."
            />
            <ReturnTile
              label={`Equity in ${horizon} Years`}
              value={horizonEquity ? fmt(horizonEquity.total) : '—'}
              sub={!horizonEquity ? 'set property value and loan balance'
                // With no schedule to amortise, the balance never moves and the
                // paydown reads as a confident zero. It is not known to be zero.
                : loanDetailUnknown ? `${fmt(horizonEquity.appreciation)} appreciation · paydown needs the loan rate and term`
                : `${fmt(horizonEquity.paydown)} paydown · ${fmt(horizonEquity.appreciation)} appreciation`}
              tone={horizonEquity && horizonEquity.total < 0 ? 'text-red-600' : undefined}
              tip="What the property gains you beyond cash flow. Paydown is contractual and happens whatever the market does; appreciation is a forecast about a market nobody controls, so they are shown apart."
            />
          </div>
          )}
        </section>
      )}


      {/* ── One chart, three readings ──
          Cash flow a year at a time, the same cash flow adding up, and the
          equity underneath it were three cards stacked down the page, two of
          them the same series drawn twice — and the table below already has
          a Cumulative column. They are one card with a switch now. */}
      {hasData && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm mb-6">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <h2 className="font-semibold text-slate-800 flex items-center gap-1.5">
              {chartView === 'annual' ? (paymentUnknown ? 'Income by Year, before mortgage' : 'Net Cash Flow by Year')
                : chartView === 'cumulative' ? 'Cumulative Net Cash Flow'
                : 'Property Equity'}
              <InfoTip label="What this chart shows">
                {chartView === 'annual'
                  ? 'Revenue less every expense and the whole mortgage payment — what hits the bank each year. Lighter bars are forecast.'
                  : chartView === 'cumulative'
                    ? 'The same cash flow, adding up: what the property has put in your pocket since you bought it. Solid is actual, dashed projected.'
                    : 'Equity grows as the loan balance falls and the property appreciates. The two lines behind it are what it is worth and what is owed.'}
              </InfoTip>
            </h2>
            <div className="flex items-center gap-1.5">
              {([
                ['annual', 'Per year'],
                ['cumulative', 'Cumulative'],
                ['equity', 'Equity'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setChartView(id)}
                  aria-pressed={chartView === id}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    chartView === id
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {chartView === 'annual' && (
            <>
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={annualData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="year" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
              <Tooltip formatter={(v: unknown) => [fmt(Number(v)), 'Net Cash Flow']} labelFormatter={(l: unknown) => `Year ${l}`} />
              <ReferenceLine y={0} stroke="#94a3b8" strokeWidth={1.5} />
              <Bar dataKey="cashFlow" name="Net Cash Flow" radius={[3, 3, 0, 0]}>
                {annualData.map((d, i) => (
                  <Cell
                    key={i}
                    fill={d.cashFlow >= 0
                      ? (d.isForecast ? '#a7f3d0' : '#10b981')
                      : (d.isForecast ? '#fecaca' : '#f87171')}
                  />
                ))}
              </Bar>
            </ComposedChart>
          </ResponsiveContainer>
            </>
          )}

          {chartView === 'cumulative' && (
            <>
              {finalRow && (
                <p className="text-xs text-slate-400 mb-1">
                  End of projection{' '}
                  <span className={`font-bold text-base ${finalRow.cumulative >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {fmt(finalRow.cumulative)}
                  </span>
                </p>
              )}
          <ResponsiveContainer width="100%" height={280}>
            <ComposedChart data={wealthData} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="fillActual" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.15} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="fillForecast" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.07} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="year" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [
                  fmt(Number(value)),
                  name === 'actual' ? 'Cumulative (Actual)' : 'Cumulative (Forecast)',
                ]}
                labelFormatter={(label: unknown) => `Year ${label}`}
              />
              <ReferenceLine y={0} stroke="#cbd5e1" strokeWidth={1.5} />
              <Area
                type="monotone"
                dataKey="actual"
                stroke="#10b981"
                strokeWidth={2.5}
                fill="url(#fillActual)"
                connectNulls={false}
                name="actual"
                dot={{ r: 4, fill: '#10b981', strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
              <Area
                type="monotone"
                dataKey="forecast"
                stroke="#10b981"
                strokeWidth={2}
                strokeDasharray="6 3"
                fill="url(#fillForecast)"
                connectNulls={false}
                name="forecast"
                dot={{ r: 3, fill: '#10b981', strokeWidth: 0 }}
                activeDot={{ r: 5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
              <p className="text-xs text-slate-400 mt-2">Solid = actuals · Dashed = projected</p>
            </>
          )}

          {chartView === 'equity' && (hasEquityData ? (
            <>
              {equityData.length > 0 && (
                <p className="text-xs text-slate-400 mb-1">
                  End of projection{' '}
                  <span className="font-bold text-base text-violet-700">{fmt(finalEquity)}</span>
                </p>
              )}
          <ResponsiveContainer width="100%" height={280}>
            <ComposedChart data={equityData} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="fillEquity" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="year" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
              <Tooltip
                formatter={(value: unknown, name: unknown) => {
                  const labels: Record<string, string> = {
                    equity: 'Equity',
                    propValue: 'Property Value',
                    loanBal: 'Loan Balance',
                  };
                  return [fmt(Number(value)), labels[String(name)] ?? String(name)];
                }}
                labelFormatter={(label: unknown) => `Year ${label}`}
              />
              <Area
                type="monotone"
                dataKey="equity"
                stroke="#8b5cf6"
                strokeWidth={2.5}
                fill="url(#fillEquity)"
                name="equity"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="propValue"
                stroke="#10b981"
                strokeWidth={1.5}
                strokeDasharray="6 3"
                name="propValue"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="loanBal"
                stroke="#f87171"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                name="loanBal"
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
              <p className="text-xs text-slate-400 mt-2">
                Purple area = equity · Green dashed = property value · Red dashed = loan balance
                {loanStructure === 'interest_only' && ' · Interest-only: balance held flat, equity builds from appreciation only'}
                {loanStructure === 'arm' && ' · ARM: projections use current APR as a fixed-rate approximation'}
              </p>
            </>
          ) : (
            <div className="h-[260px] flex flex-col items-center justify-center text-center">
              <p className="text-slate-600 text-sm font-medium mb-1">Nothing to project equity from yet</p>
              <p className="text-slate-400 text-xs max-w-sm">
                Equity is what the property is worth less what is owed on it. Enter both on the property&rsquo;s{' '}
                <Link href="/properties" className="text-emerald-600 hover:underline">Setup tab</Link>, under Asset and
                Mortgage.
              </p>
            </div>
          ))}
        </div>
      )}

      {/* What the equity is worth beside what the cash flow is worth. Figures
          rather than a chart, so they stay whichever view is showing. */}
      {hasEquityData && (
        <>
        <div className="grid grid-cols-3 gap-4 mb-6">
          <KpiCard
            label="Current Equity"
            value={fmt(currentEquity)}
            sub={`${fmt(propertyValue)} value − ${fmt(loanBalance)} loan`}
            positive={currentEquity >= 0}
          />
          <KpiCard
            label="End-of-Forecast Equity"
            value={equityData.length > 0 ? fmt(finalEquity) : '—'}
            sub="Principal paydown + appreciation"
            positive={finalEquity >= 0}
          />
          {/* Cumulative cash flow is half of this, and with no mortgage
              recorded that half is overstated by the whole of it. A wealth
              figure is the last place to let that through. */}
          <KpiCard
            label="Total Projected Wealth"
            value={paymentUnknown ? '—' : fmt(totalWealth)}
            sub={paymentUnknown ? 'needs the monthly payment' : 'Equity + cumulative cash flow'}
            positive={paymentUnknown ? null : totalWealth >= 0}
            large
          />
        </div>

        <p className="text-xs text-slate-400 mb-6">
          {deployedCapital > 0 && (paybackYear
            ? `${fmt(deployedCapital)} of capital back by ${paybackYear.year}, in year ${paybackYear.year - currentYear + 1}. `
            : `${fmt(deployedCapital)} of capital is not back inside this projection. `)}
          {annualisedReturnPct != null && (
            <>
              <span className={returnStatus.color}>
                {annualisedReturnPct >= 0 ? '' : '−'}{Math.abs(annualisedReturnPct).toFixed(1)}%/yr
              </span>
              {` against a ${benchmarkPct}% benchmark, counting equity and cash flow together.`}
            </>
          )}
        </p>
        <p className="text-xs text-slate-400 mb-6">
          {deployedCapital > 0 && (paybackYear
            ? `${fmt(deployedCapital)} of capital back by ${paybackYear.year}, in year ${paybackYear.year - currentYear + 1}. `
            : `${fmt(deployedCapital)} of capital is not back inside this projection. `)}
          {annualisedReturnPct != null && (
            <>
              <span className={returnStatus.color}>
                {annualisedReturnPct >= 0 ? '' : '−'}{Math.abs(annualisedReturnPct).toFixed(1)}%/yr
              </span>
              {` against a ${benchmarkPct}% benchmark, counting equity and cash flow together.`}
            </>
          )}
        </p>
        </>
      )}

      {/* ── Total Return Summary ── */}
      {hasEquityData && settings?.totalCapitalDeployed && (() => {
        const deployed = settings.totalCapitalDeployed!;
        const reno = settings.renovationCosts ?? 0;
        const downPayment = deployed - reno;
        const equityNow = currentEquity;
        const equityGainNow = equityNow - deployed;
        const totalReturnNow = equityGainNow + cashToDate;
        const returnPctNow = (totalReturnNow / deployed) * 100;

        const totalProjectedCash = cashToDate + projectedCash;
        const equityGainEnd = finalEquity - deployed;
        const totalReturnEnd = equityGainEnd + totalProjectedCash;
        const returnPctEnd = (totalReturnEnd / deployed) * 100;

        // Every line of this is cash flow measured against capital, and cash
        // flow that has not been charged a mortgage is not a return.
        if (paymentUnknown) return null;

        return (
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm mb-6">
            <h2 className="font-semibold text-slate-800 mb-5 flex items-center gap-1.5">
              Total Return on Investment
              <InfoTip label="How this is measured">
                Equity position plus cumulative cash flow, measured against all capital deployed.
              </InfoTip>
            </h2>

            {/* Capital stack */}
            <div className="grid grid-cols-3 gap-4 mb-5 pb-5 border-b border-slate-100">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Total Capital Deployed</p>
                <p className="text-2xl font-bold text-slate-900">{fmt(deployed)}</p>
                {reno > 0 && (
                  <div className="mt-2 space-y-0.5">
                    <p className="text-[11px] text-slate-400">↳ Down payment: {fmt(downPayment)}</p>
                    <p className="text-[11px] text-slate-400">↳ Renovation + startup: {fmt(reno)}</p>
                  </div>
                )}
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Current Equity</p>
                <p className="text-2xl font-bold text-slate-900">{fmt(equityNow)}</p>
                <p className="text-[11px] text-slate-400 mt-2">{fmt(propertyValue)} value − {fmt(loanBalance)} loan</p>
              </div>
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Cash Flow to Date</p>
                <p className={`text-2xl font-bold ${cashToDate >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{fmt(cashToDate)}</p>
                <p className="text-[11px] text-slate-400 mt-2">{actualRows.length} year{actualRows.length !== 1 ? 's' : ''} of actuals</p>
              </div>
            </div>

            {/* Return comparison: today vs end of forecast */}
            <div className="grid grid-cols-2 gap-6">
              <div className="bg-slate-50 rounded-lg p-4">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">Today</p>
                <p className={`text-3xl font-bold mb-1 ${totalReturnNow >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                  {totalReturnNow >= 0 ? '+' : ''}{fmt(totalReturnNow)}
                </p>
                <p className={`text-sm font-semibold mb-3 ${returnPctNow >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                  {returnPctNow >= 0 ? '+' : ''}{returnPctNow.toFixed(1)}% on capital
                </p>
                <p className="text-[11px] text-slate-400">
                  Equity {equityGainNow >= 0 ? 'gain' : 'shortfall'} {fmt(Math.abs(equityGainNow))} {equityGainNow >= 0 ? '+' : '−'} {fmt(Math.abs(cashToDate))} cash flow
                </p>
              </div>
              <div className="bg-violet-50 rounded-lg p-4">
                <p className="text-xs font-semibold text-violet-500 uppercase tracking-wide mb-3">End of Forecast</p>
                <p className={`text-3xl font-bold mb-1 ${totalReturnEnd >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                  {totalReturnEnd >= 0 ? '+' : ''}{fmt(totalReturnEnd)}
                </p>
                <p className={`text-sm font-semibold mb-3 ${returnPctEnd >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                  {returnPctEnd >= 0 ? '+' : ''}{returnPctEnd.toFixed(1)}% on capital
                </p>
                <p className="text-[11px] text-slate-400">
                  Equity {equityGainEnd >= 0 ? 'gain' : 'shortfall'} {fmt(Math.abs(equityGainEnd))} {equityGainEnd >= 0 ? '+' : '−'} {fmt(Math.abs(totalProjectedCash))} cash flow
                </p>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Year-by-Year Table ── */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
              <th className="px-4 py-3 font-medium">Year</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium text-right">Net Cash Flow</th>
              <th className="px-4 py-3 font-medium text-right">Cumulative</th>
              <th className="px-4 py-3 font-medium text-right">Gross Revenue</th>
              <th className="px-4 py-3 font-medium text-right">Platform Fees</th>
              <th className="px-4 py-3 font-medium text-right">Op. Expenses</th>
              <th className="px-4 py-3 font-medium text-right">PITI</th>
              <th className="px-4 py-3 font-medium text-right">Growth</th>
              <th className="px-4 py-3 font-medium w-20" />
            </tr>
          </thead>
          <tbody>
            {enriched.map(row => {
              const isEditing = editingYear === row.year;
              const isCurrent = row.year === currentYear;
              const hasOverride = row.isManualRevenue || row.isManualExpenses || row.isManualPiti;

              if (isEditing) {
                return (
                  <tr key={row.year} className="border-b border-slate-100 ">
                    <td className="px-4 py-3 font-bold text-slate-800">{row.year}</td>
                    <td className="px-4 py-3"><TypeBadge type={row.type} manual={row.isManualEntry} blended={row.blended} /></td>
                    <td className="px-4 py-3 text-right text-slate-400 text-xs">recalc on save</td>
                    <td className="px-4 py-3 text-right text-slate-400 text-xs">—</td>
                    <td className="px-4 py-3">
                      <EditCell value={overrideDraft.revenue} placeholder={String(row.grossRevenue)}
                        onChange={v => setOverrideDraft(d => ({ ...d, revenue: v }))}
                        onBlur={() => scheduleRowSave(row.year)} onFocus={cancelRowSave} />
                    </td>
                    <td className="px-4 py-3 text-right text-slate-400 text-xs">{fmt(row.platformFees)}</td>
                    <td className="px-4 py-3">
                      <EditCell value={overrideDraft.expenses} placeholder={String(row.operatingExpenses)}
                        onChange={v => setOverrideDraft(d => ({ ...d, expenses: v }))}
                        onBlur={() => scheduleRowSave(row.year)} onFocus={cancelRowSave} />
                    </td>
                    <td className="px-4 py-3">
                      <EditCell value={overrideDraft.piti} placeholder={String(row.piti)}
                        onChange={v => setOverrideDraft(d => ({ ...d, piti: v }))}
                        onBlur={() => scheduleRowSave(row.year)} onFocus={cancelRowSave} />
                    </td>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3">
                      <button
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => { cancelRowSave(); setEditingYear(null); }}
                        className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-600"
                        title="Discard changes"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              }

              return (
                <tr key={row.year}
                  className={`border-b border-slate-50 ${isCurrent ? '' : row.type === 'forecast' ? 'bg-slate-50/50' : ''}`}
                >
                  <td className="px-4 py-3 font-bold text-slate-800">
                    {row.year}
                    {isCurrent && <span className="ml-2 text-[10px] font-normal text-blue-500 uppercase tracking-wide">current</span>}
                  </td>
                  <td className="px-4 py-3">
                    <TypeBadge type={row.type} manual={row.isManualEntry} blended={row.blended} />
                  </td>

                  {/* Net Cash Flow — hero column */}
                  <td className={`px-4 py-3 text-right font-bold text-base ${row.netIncome >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {row.netIncome >= 0 ? fmt(row.netIncome) : `(${fmt(Math.abs(row.netIncome))})`}
                  </td>

                  {/* Cumulative */}
                  <td className={`px-4 py-3 text-right font-semibold ${row.cumulative >= 0 ? 'text-slate-700' : 'text-red-500'}`}>
                    {fmt(row.cumulative)}
                  </td>

                  <td className="px-4 py-3 text-right text-slate-600">
                    {fmt(row.grossRevenue)}
                    {row.isManualRevenue && <span className="ml-1 text-[10px] text-amber-600">manual</span>}
                    {row.blended && !row.isManualRevenue && row.ytdGross !== undefined && row.forecastGross !== undefined && (
                      <div className="text-[10px] text-slate-400 font-normal">
                        {fmt(row.ytdGross)} act + {fmt(row.forecastGross)} proj
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-500">
                    {row.platformFees > 0 ? `(${fmt(row.platformFees)})` : <span className="text-slate-300">—</span>}
                    {row.blended && row.ytdPlatformFees !== undefined && row.forecastPlatformFees !== undefined && (
                      <div className="text-[10px] text-slate-400 font-normal">
                        {fmt(row.ytdPlatformFees)} act + {fmt(row.forecastPlatformFees)} proj
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-500">
                    ({fmt(row.operatingExpenses)})
                    {row.isManualExpenses && <span className="ml-1 text-[10px] text-amber-600">manual</span>}
                    {row.blended && !row.isManualExpenses && row.ytdOpEx !== undefined && row.forecastOpEx !== undefined && (
                      <div className="text-[10px] text-slate-400 font-normal">
                        {fmt(row.ytdOpEx)} act + {fmt(row.forecastOpEx)} proj
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-500">
                    {paymentUnknown && !row.isManualPiti ? '—' : `(${fmt(row.piti)})`}
                    {row.isManualPiti && <span className="ml-1 text-[10px] text-amber-600">manual</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.growthPct !== null ? (
                      <span className={`text-xs font-semibold ${row.growthPct > 0 ? 'text-emerald-600' : row.growthPct < 0 ? 'text-red-500' : 'text-slate-400'}`}>
                        {row.growthPct > 0 ? '+' : ''}{row.growthPct}%
                      </span>
                    ) : <span className="text-xs text-slate-300">—</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => startEditRow(row)}
                        className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-600"
                        title="Override revenue / expenses / PITI">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {(hasOverride || row.isManualEntry) && (
                        <button onClick={() => clearRowOverride(row.year)}
                          className="p-1.5 rounded hover:bg-red-50 text-slate-300 hover:text-red-500"
                          title={row.isManualEntry ? 'Remove this year' : 'Clear manual overrides'}>
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* A prior year is entered on the property it belongs to, month by
          month, where it also shapes the plan across the year. This page
          had a second form for the same thing that took one annual figure. */}
      {!isPortfolio && (
        <p className="mt-4 text-sm text-slate-500">
          Years from before the app kept the books are entered on the{' '}
          <Link href="/properties" className="text-emerald-600 underline font-medium">property&rsquo;s Setup tab</Link>,
          under Historical data — month by month, which is what shapes the plan across the year.
        </p>
      )}

      <p className="text-xs text-slate-400 mt-3">
        Pencil = override revenue, expenses, or PITI for any row. X = remove overrides (or remove manual year).
        Growth rates apply to both revenue and expenses. PITI always shown as full 12-month cost.
      </p>
    </div>
  );
}

function EditCell({ value, placeholder, onChange, onBlur, onFocus }: {
  value: string; placeholder: string; onChange: (v: string) => void;
  onBlur?: () => void; onFocus?: () => void;
}) {
  return (
    <div className="flex flex-col items-end gap-0.5">
      <input type="number" value={value} placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        onBlur={onBlur} onFocus={onFocus}
        className="w-32 text-sm border border-emerald-300 rounded-lg px-2 py-1 text-right" />
      <span className="text-[10px] text-slate-400">blank = auto</span>
    </div>
  );
}

function TypeBadge({ type, manual, blended }: { type: ForecastYear['type']; manual?: boolean; blended?: boolean }) {
  if (manual) return (
    <span className="text-[10px] uppercase tracking-wide text-amber-700 px-1.5 py-0.5 rounded font-medium">Manual</span>
  );
  if (blended) return (
    <span className="text-[10px] uppercase tracking-wide bg-violet-50 text-violet-700 px-1.5 py-0.5 rounded font-medium">YTD+Proj</span>
  );
  if (type === 'actual') return (
    <span className="text-[10px] uppercase tracking-wide text-emerald-700 px-1.5 py-0.5 rounded font-medium">Actual</span>
  );
  if (type === 'partial') return (
    <span className="text-[10px] uppercase tracking-wide text-blue-600 px-1.5 py-0.5 rounded font-medium">Partial</span>
  );
  return (
    <span className="text-[10px] uppercase tracking-wide text-slate-500 px-1.5 py-0.5 rounded font-medium">Forecast</span>
  );
}

/**
 * One return figure, with the explanation behind it kept out of the way.
 *
 * These are ratios rather than money, and a ratio with no definition beside it
 * is an invitation to read it as the wrong one — a cap rate that quietly left
 * tax and insurance in would look like a good year.
 */
function ReturnTile({ label, value, sub, tip, tone, scale, reading }: {
  label: string;
  value: string;
  sub: string;
  tip: string;
  tone?: string;
  /** The range this figure is read against, where it has one. */
  scale?: Scale;
  /** The figure itself, for placing on that range. */
  reading?: number | null;
}) {
  const read = scale ? readScale(reading ?? null, scale) : null;
  return (
    <div className="px-4 py-4 border-b border-slate-100 even:border-l even:border-slate-100 lg:border-b-0 lg:border-l lg:first:border-l-0">
      <p className="text-[11px] text-slate-400 uppercase tracking-wide font-semibold flex items-center gap-1">
        {label}
        <InfoTip label={label}>{tip}</InfoTip>
      </p>
      <div className="flex items-baseline gap-2 mt-1">
        <p className={`text-xl font-bold leading-tight ${tone ?? 'text-slate-900'}`}>{value}</p>
        {/* The verdict rides beside the figure rather than under it, so the two
            are read as one thing — a number and what it means. */}
        {read && (
          <span className={`text-[11px] font-semibold ${TONE_TEXT[read.band.tone]}`}>
            {read.band.label}
          </span>
        )}
      </div>
      <p className="text-[11px] text-slate-400 truncate mt-0.5">{sub}</p>
      {scale && <MetricScale value={reading ?? null} scale={scale} label={label} />}
    </div>
  );
}
