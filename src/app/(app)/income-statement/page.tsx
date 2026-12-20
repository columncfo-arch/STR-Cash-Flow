'use client';
import MonthStepper from '@/components/MonthStepper';
import { useEffect, useState } from 'react';
import { AnnualStatement, ExpenseCategory, MonthlyStatement, Platform, PnLSummary, PropertyModel, Settings } from '@/types';
import { mergeStatements } from '@/lib/statementMerge';
import { seriesColor } from '@/lib/seriesColors';
import type { PortfolioEntry } from '@/app/api/portfolio/route';

type PortfolioData = { currency: string; years: number[]; entries: PortfolioEntry[] };
import { getMonth, getYear } from 'date-fns';
import { Download } from 'lucide-react';
import InfoTip from '@/components/InfoTip';
import {
  ComposedChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  ReferenceLine, Cell,
} from 'recharts';

const MONTHS_LONG = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];
const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

const PLATFORMS = ['airbnb','booking','vrbo','direct','other'] as Platform[];
/**
 * An axis tick that stays distinct when the range is narrow. Rounding everything
 * to whole thousands printed "$-3k" on every gridline of a one-month year.
 */
const axisMoney = (v: number) => {
  const abs = Math.abs(v);
  const s = abs >= 10000 ? `$${Math.round(abs / 1000)}k`
    : abs >= 1000 ? `$${(abs / 1000).toFixed(1)}k`
    : `$${Math.round(abs)}`;
  return v < 0 ? `\u2212${s}` : s;
};

const platformLabel = (p: string) => p === 'booking' ? 'Booking.com' : p.charAt(0).toUpperCase() + p.slice(1);

type Mode = 'month' | 'ytd' | 'prior_year' | 'full_year';

/** The operating lines, in the order a statement reads them. Capital spend is
 *  deliberately absent: it is reported below every total, not among these. */
const EXPENSE_LINES: [ExpenseCategory, string][] = [
  ['cleaning', 'Cleaning'],
  ['electric', 'Electric'],
  ['water', 'Water'],
  ['internet', 'Internet'],
  ['yard_care', 'Yard Care'],
  ['supplies', 'Supplies'],
  ['maintenance', 'Maintenance'],
  ['other', 'Other'],
];

function emptyBreakdown() {
  return Object.fromEntries(
    PLATFORMS.map(p => [p, { income: 0, nights: 0, bookings: 0 }])
  ) as Record<Platform, { income: number; nights: number; bookings: number }>;
}

function sumMonths(months: MonthlyStatement[]): PnLSummary & { totalNights: number; avgOccupancy: number; byPlatform: Record<Platform, { income: number; nights: number; bookings: number }> } {
  const byPlatform = emptyBreakdown();
  let totalNights = 0;
  let totalOccupancy = 0;
  let grossRevenue = 0;
  let leaseRevenue = 0;
  let platformFees = 0;
  let refunds = 0;
  let totalOperatingExpenses = 0;
  let piti = 0;
  let mortgageInterest = 0;
  let mortgagePrincipal = 0;
  let mortgageTaxesInsurance = 0;

  let fastPayFees = 0;
  let taxRemitted = 0;
  let ownerTaxes = 0;
  let escrow = 0;
  let capitalExpenses = 0;
  const expensesByCategory = { cleaning: 0, electric: 0, water: 0, internet: 0, yard_care: 0, supplies: 0, refund: 0, maintenance: 0, capex: 0, other: 0 };

  for (const m of months) {
    totalNights += m.totalNights;
    totalOccupancy += m.occupancyRate;
    grossRevenue += m.grossRevenue;
    leaseRevenue += m.leaseRevenue;
    platformFees += m.platformFees;
    fastPayFees += m.fastPayFees;
    taxRemitted += m.taxRemitted;
    ownerTaxes += m.ownerTaxes;
    escrow += m.escrow;
    capitalExpenses += m.capitalExpenses;
    refunds += m.refunds;
    totalOperatingExpenses += m.totalOperatingExpenses;
    piti += m.piti;
    mortgageInterest += m.mortgageInterest;
    mortgagePrincipal += m.mortgagePrincipal;
    mortgageTaxesInsurance += m.mortgageTaxesInsurance;
    for (const cat of Object.keys(expensesByCategory) as (keyof typeof expensesByCategory)[]) {
      expensesByCategory[cat] += m.expensesByCategory[cat] ?? 0;
    }
    for (const p of PLATFORMS) {
      byPlatform[p].income += m.byPlatform[p].income;
      byPlatform[p].nights += m.byPlatform[p].nights;
      byPlatform[p].bookings += m.byPlatform[p].bookings;
    }
  }

  // The same arithmetic buildPnL does, over a slice of months. Property tax
  // and insurance are operating costs and sit above operating income; only
  // what is left of the payment comes off below it, so cash flow still nets
  // the whole payment exactly once.
  const netRevenue = grossRevenue - platformFees - fastPayFees - taxRemitted - refunds;
  const operatingIncome = netRevenue - totalOperatingExpenses - escrow;
  // Profit after what the property costs to carry; cash flow after the principal
  // repayment on top, which is equity rather than an expense
  const netProfit = operatingIncome - mortgageInterest - (mortgageTaxesInsurance - escrow);
  const netIncome = operatingIncome - (piti - escrow);

  return {
    grossRevenue, leaseRevenue, platformFees, fastPayFees, taxRemitted, refunds, netRevenue,
    expensesByCategory, ownerTaxes, escrow, capitalExpenses, totalOperatingExpenses,
    operatingIncome, piti,
    mortgageInterest, mortgagePrincipal, mortgageTaxesInsurance,
    netProfit, netIncome,
    totalNights,
    avgOccupancy: months.length ? totalOccupancy / months.length : 0,
    byPlatform,
  };
}

export default function IncomeStatementPage() {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [years, setYears] = useState<number[]>([]);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [mode, setMode] = useState<Mode>('ytd');
  // Which units the statement covers. Absence means included, so a property
  // added later appears rather than having to be switched on.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [onlyModel, setOnlyModel] = useState<PropertyModel | 'all'>('all');
  const today = new Date();
  const currentMonthIdx = getMonth(today);
  const currentYear = getYear(today);

  const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: data?.currency ?? settings?.currency ?? 'USD',
      maximumFractionDigits: 0,
    }).format(n);

  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then(setSettings).catch(() => {});
  }, []);

  const fetchYear = mode === 'prior_year' ? currentYear - 1
    : mode === 'ytd' ? currentYear
    : selectedYear;

  // Every property's year in one call — the same call the dashboard makes, so
  // a figure here and the same figure there are built from one source and
  // cannot disagree.
  useEffect(() => {
    fetch(`/api/portfolio?year=${fetchYear}`)
      .then(r => r.json())
      .then((d: PortfolioData) => {
        setData(d);
        const available = [...(d.years ?? [])];
        if (!available.includes(fetchYear)) available.push(fetchYear);
        setYears(available.sort((a, b) => b - a));
      })
      .catch(() => {});
  }, [fetchYear]);

  const allEntries = data?.entries ?? [];
  /** The hue this unit wears on the dashboard chart, so the two pages agree
   *  about which colour is which property. */
  const colorOf = (id: string) =>
    seriesColor(Math.max(0, allEntries.findIndex(e => e.property.id === id)));
  const mixed = new Set(allEntries.map(e => e.property.model ?? 'str')).size > 1;
  const ofModel = allEntries.filter(
    e => onlyModel === 'all' || (e.property.model ?? 'str') === onlyModel,
  );
  /** The units the statement is of, in the order the portfolio holds them. */
  const shown = ofModel.filter(e => !hidden.has(e.property.id));

  /** The months of one unit's year that the period picker has chosen. */
  const sliceOf = (statement: AnnualStatement): MonthlyStatement[] =>
    mode === 'month'
      ? ([statement.months[selectedMonth - 1]].filter(Boolean) as MonthlyStatement[])
      : mode === 'ytd'
        ? statement.months.slice(0, currentMonthIdx + 1)
        : statement.months;

  /**
   * One column per unit, and a Total built by merging them rather than by
   * adding up the columns — occupancy is a share and does not add, and the
   * merge is the one place that knows it.
   */
  const columns: { id: string; label: string; pnl: ReturnType<typeof sumMonths> }[] =
    shown.map(e => ({
      id: e.property.id,
      label: e.property.name,
      pnl: sumMonths(sliceOf(e.statement as AnnualStatement)),
    }));

  const merged: AnnualStatement | null = shown.length
    ? mergeStatements(shown.map(e => e.statement as AnnualStatement))
    : null;
  const statement = merged;
  const activeMonthsSlice: MonthlyStatement[] = merged ? sliceOf(merged) : [];

  /**
   * The statement, a column per property.
   *
   * One property is the statement as it always was. Several put the units
   * side by side with a Total beside them, because the question a portfolio
   * P&L is asked is which unit a line belongs to — a single merged column
   * answers "how much cleaning" and never "whose".
   */
  function PnLTable({ columns, total, label, months: monthCount }: {
    columns: { id: string; label: string; pnl: ReturnType<typeof sumMonths> }[];
    total: ReturnType<typeof sumMonths>;
    label: string;
    months: number;
  }) {
    const hasData = total.grossRevenue > 0 || total.totalOperatingExpenses > 0 || total.piti > 0;
    const hasFees = total.platformFees > 0;
    const hasFastPayFees = total.fastPayFees > 0;
    const hasTaxRemitted = total.taxRemitted > 0;
    const hasRefunds = total.refunds > 0;
    const hasExpenses = total.totalOperatingExpenses > 0;
    const hasPITI = total.piti > 0;
    // Only separate interest from principal when the loan settings support it;
    // otherwise the payment stays one line rather than an invented split.
    const splitDerived = total.mortgagePrincipal > 0 || total.mortgageInterest > 0;
    // With one unit its column IS the total, and printing it twice invites the
    // reader to look for the difference
    const showTotal = columns.length > 1;

    function Row({ label: l, pick, indent = false, bold = false, accent = false, negative = false, separator = false }: {
      label: string;
      pick: (p: ReturnType<typeof sumMonths>) => number;
      indent?: boolean; bold?: boolean; accent?: boolean; negative?: boolean; separator?: boolean;
    }) {
      // A line one unit has and another does not reads as a dash, not as a
      // red ($0): with a column each, most lines are blank for somebody, and
      // zeros in the deduction colour make a statement look full of losses.
      const cell = (value: number, strong: boolean) => (
        <td className={`px-4 py-2 text-right whitespace-nowrap ${
          value === 0 ? 'text-slate-300' :
          accent ? (value >= 0 ? 'text-emerald-700' : 'text-red-600') :
          negative ? 'text-red-500' :
          bold ? 'text-slate-800' : 'text-slate-600'
        } ${bold ? 'text-base' : 'text-sm'} ${strong ? 'font-semibold' : ''}`}>
          {value === 0 ? '—' : negative || value < 0 ? `(${fmt(Math.abs(value))})` : fmt(value)}
        </td>
      );
      return (
        <tr className={`${separator ? 'border-t-2 border-slate-200' : 'border-t border-slate-50'} ${bold ? 'font-semibold' : ''}`}>
          <td className={`px-4 py-2 text-slate-700 whitespace-nowrap ${indent ? 'pl-8 text-slate-500 text-sm' : ''}`}>{l}</td>
          {columns.map(c => cell(pick(c.pnl), false))}
          {showTotal && cell(pick(total), true)}
        </tr>
      );
    }

    /** A heading that spans the whole statement, whatever its width. */
    const SectionRow = ({ children }: { children: React.ReactNode }) => (
      <tr>
        <td
          colSpan={columns.length + (showTotal ? 2 : 1)}
          className="px-4 pt-3 pb-1 text-xs font-semibold text-slate-400 uppercase tracking-wide border-t border-slate-100"
        >
          {children}
        </td>
      </tr>
    );

    if (!hasData) {
      return (
        <div className="border border-amber-200 rounded-xl p-5 mb-6 text-sm text-amber-800">
          No data yet for {label}. Go to Import Earnings and upload a CSV from your platform dashboard to get started.
        </div>
      );
    }

    return (
      <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden mb-6">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
          <h2 className="font-semibold text-slate-800">{label} — Profit &amp; Loss</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            {/* Named columns, because beyond one unit a figure without a name
                over it belongs to nobody */}
            {columns.length > 1 && (
              <thead>
                <tr className="bg-white border-b border-slate-200 text-xs text-slate-500">
                  <th className="px-4 py-2 text-left font-medium" />
                  {columns.map(c => (
                    <th key={c.id} className="px-4 py-2 text-right font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-sm shrink-0"
                          style={{ background: colorOf(c.id) }}
                        />
                        {c.label}
                      </span>
                    </th>
                  ))}
                  <th className="px-4 py-2 text-right font-semibold text-slate-700 whitespace-nowrap">Total</th>
                </tr>
              </thead>
            )}
            <tbody>
              {/* Revenue */}
              <Row label="Gross Revenue" pick={p => p.grossRevenue} bold />
              {PLATFORMS.filter(p => total.byPlatform[p].income > 0).map(p => (
                <Row key={p} label={platformLabel(p)} pick={x => x.byPlatform[p].income} indent />
              ))}
              {total.leaseRevenue > 0 && <Row label="Rent" pick={p => p.leaseRevenue} indent />}
              {hasFees && <Row label="Platform Fees" pick={p => p.platformFees} indent negative />}
              {hasFastPayFees && <Row label="Fast Pay Fees" pick={p => p.fastPayFees} indent negative />}
              {hasTaxRemitted && <Row label="Tax Remitted by Platform" pick={p => p.taxRemitted} indent negative />}
              {hasRefunds && <Row label="Guest Refunds" pick={p => p.refunds} indent negative />}
              <Row label="Net Revenue" pick={p => p.netRevenue} bold separator accent />

              {/* Operating expenses */}
              {hasExpenses && (
                <>
                  <SectionRow>Operating Expenses</SectionRow>
                  {EXPENSE_LINES.filter(([key]) => total.expensesByCategory[key] > 0).map(([key, l]) => (
                    <Row key={key} label={l} pick={p => p.expensesByCategory[key]} indent negative />
                  ))}
                  {total.ownerTaxes > 0 && <Row label="Lodging Tax (Owner Remits)" pick={p => p.ownerTaxes} indent negative />}
                  {/* Paid inside the mortgage payment, but a cost of owning
                      the place rather than of borrowing against it — so it
                      is charged here, above NOI, and the payment below is
                      lighter by the same amount. */}
                  {total.escrow > 0 && (
                    <Row label="Property Tax & Insurance" pick={p => p.escrow} indent negative />
                  )}
                  <Row label="Total Operating Expenses" pick={p => p.totalOperatingExpenses + p.escrow} bold separator negative />
                </>
              )}

              <Row label="Operating Income" pick={p => p.operatingIncome} bold separator accent />

              {/* PITI, split into what it costs and what it buys. Principal
                  repayment is not an expense — it is cash moving into equity —
                  so it sits below net income rather than inside it. */}
              {hasPITI && (
                <>
                  <SectionRow>Cost of Carrying the Property</SectionRow>
                  {splitDerived ? (
                    <>
                      <Row label={`Mortgage Interest (${monthCount} mo)`} pick={p => p.mortgageInterest} indent negative />
                      {/* Whatever the loan and the named escrow do not
                          account for: PMI, an association fee, a shortfall.
                          Zero on a payment that decomposes exactly. */}
                      {total.mortgageTaxesInsurance - total.escrow > 0.5 && (
                        <Row
                          label={`Rest of the payment (${monthCount} mo)`}
                          pick={p => p.mortgageTaxesInsurance - p.escrow}
                          indent negative
                        />
                      )}
                    </>
                  ) : (
                    <Row
                      label={`${total.escrow > 0 ? 'Mortgage, less tax & insurance' : 'PITI'} (${monthCount} mo)`}
                      pick={p => p.piti - p.escrow}
                      indent negative
                    />
                  )}
                </>
              )}

              <Row label="Net Income" pick={p => p.netProfit} bold separator accent />

              {hasPITI && splitDerived && (
                <>
                  <SectionRow>Cash Flow</SectionRow>
                  <Row label={`Principal Repaid (${monthCount} mo, equity built)`} pick={p => p.mortgagePrincipal} indent negative />
                  <Row label="Cash Flow" pick={p => p.netIncome} bold separator accent />
                </>
              )}
              {hasPITI && !splitDerived && (
                <Row label="Cash Flow" pick={p => p.netIncome} bold separator accent />
              )}

              {/* Capital spend is not an operating expense: it buys an asset
                  rather than running one, so it sits below every total and is
                  excluded from NOI. */}
              {total.capitalExpenses > 0 && (
                <>
                  <SectionRow>Capital Expenditures (excluded from NOI)</SectionRow>
                  <Row label="Capital Expenditures" pick={p => p.capitalExpenses} indent negative />
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }


  function KPICards({ pnl }: { pnl: ReturnType<typeof sumMonths> }) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-6">
        {[
          { l: 'Gross Revenue', v: fmt(pnl.grossRevenue) },
          { l: 'Net Revenue', v: fmt(pnl.netRevenue) },
          { l: 'Operating Income', v: fmt(pnl.operatingIncome), accent: true },
          // Both, and labelled apart: they differ by the principal repaid, and
          // showing one of them under the other's name is what made the page
          // disagree with the dashboard
          { l: 'Net Income', v: fmt(pnl.netProfit), accent: true },
          { l: 'Cash Flow', v: fmt(pnl.netIncome), accent: true },
        ].map(c => (
          <div key={c.l} className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p className="text-xs text-slate-500">{c.l}</p>
            <p className={`text-xl font-bold mt-1 ${c.accent ? (parseFloat(c.v.replace(/[^0-9.-]/g, '')) >= 0 ? 'text-emerald-700' : 'text-red-600') : 'text-slate-900'}`}>{c.v}</p>
          </div>
        ))}
      </div>
    );
  }

  /**
   * The statement as a spreadsheet, laid out the way it is on screen: a
   * column per unit and a Total beside them. Written from the same line list
   * the table renders from, so a line can never appear in one and not the
   * other.
   */
  function exportCSV(label: string) {
    const showTotal = columns.length > 1;
    const header = ['', ...columns.map(c => c.label), ...(showTotal ? ['Total'] : [])];
    const line = (
      l: string, pick: (p: ReturnType<typeof sumMonths>) => number, sign: 1 | -1 = 1,
    ) => [
      l,
      ...columns.map(c => (sign * pick(c.pnl)).toFixed(2)),
      ...(showTotal && activePnL ? [(sign * pick(activePnL)).toFixed(2)] : []),
    ];

    const rows: string[][] = [
      [`${label} — P&L`],
      [],
      header,
      ['REVENUE'],
      line('Gross Revenue', p => p.grossRevenue),
      ...(activePnL && activePnL.leaseRevenue > 0 ? [line('Rent', p => p.leaseRevenue)] : []),
      line('Platform Fees', p => p.platformFees, -1),
      line('Fast Pay Fees', p => p.fastPayFees, -1),
      line('Tax Remitted by Platform', p => p.taxRemitted, -1),
      line('Guest Refunds', p => p.refunds, -1),
      line('Net Revenue', p => p.netRevenue),
      [],
      ['OPERATING EXPENSES'],
      ...EXPENSE_LINES.map(([key, l]) => line(l, p => p.expensesByCategory[key], -1)),
      line('Lodging Tax (Owner Remits)', p => p.ownerTaxes, -1),
      line('Total Operating Expenses', p => p.totalOperatingExpenses, -1),
      [],
      line('Operating Income', p => p.operatingIncome),
      [],
      line('Mortgage Interest', p => p.mortgageInterest, -1),
      line('Taxes, Insurance & Escrow', p => p.mortgageTaxesInsurance, -1),
      line('Net Income', p => p.netProfit),
      [],
      line('Principal Repaid (equity built)', p => p.mortgagePrincipal, -1),
      line('Cash Flow', p => p.netIncome),
      [],
      line('Capital Expenditures (excluded from NOI)', p => p.capitalExpenses, -1),
    ];
    // A name can hold a comma; a number cannot, so only the labels are quoted
    const csv = rows
      .map(r => r.map(cell => (/[",]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(','))
      .join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `pnl-${mode}-${fetchYear}.csv`;
    a.click();
  }

  const yearOptions = [...new Set([...years, currentYear, currentYear + 1, currentYear + 2])].sort((a, b) => b - a);

  const activePnL = activeMonthsSlice.length > 0 ? sumMonths(activeMonthsSlice) : null;

  const activeLabel = mode === 'month'
    ? `${MONTHS_LONG[selectedMonth - 1]} ${fetchYear}`
    : mode === 'ytd'
    ? `Jan – ${MONTHS_SHORT[currentMonthIdx]} ${currentYear} YTD`
    : mode === 'prior_year'
    ? `Full Year ${currentYear - 1}`
    : `Full Year ${selectedYear}`;

  const pitiMonths = mode === 'month' ? 1 : mode === 'ytd' ? currentMonthIdx + 1 : 12;

  /** Is this month (1-12) inside the period the picker has chosen? */
  const inWindow = (month: number) =>
    mode === 'month' ? month === selectedMonth
      : mode === 'ytd' ? month <= currentMonthIdx + 1
      : true;

  // This page is built from bookings alone. A year can also carry figures typed
  // straight into the forecast, and those drive the projections without ever
  // appearing here — which looks like missing data rather than data kept
  // somewhere else. Say which it is instead of leaving the reader to guess.
  const override = settings?.forecastOverrides?.[String(fetchYear)];
  const hasManualFigures = Boolean(
    override && (override.isManualYear || override.revenue != null || override.monthlyRevenue?.some(v => v > 0)),
  );
  const monthsWithBookings = activeMonthsSlice.filter(m => m.grossRevenue > 0).length;
  const emptyPitiMonths = Math.max(0, pitiMonths - monthsWithBookings);
  const pitiOnEmptyMonths = emptyPitiMonths * (settings?.monthlyPITI ?? 0);

  return (
    <div className="max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Income Statement</h1>
          <p className="text-slate-500 text-sm mt-1">
            {allEntries.length <= 1
              ? (allEntries[0]?.property.name ?? settings?.propertyName)
              : shown.length === allEntries.length
                ? `All ${allEntries.length} properties`
                : shown.length === 0
                  ? 'No properties selected'
                  : shown.map(e => e.property.name).join(' · ')}
          </p>
        </div>
        <button
          onClick={() => activePnL && exportCSV(activeLabel)}
          className="flex items-center gap-2 border border-slate-200 bg-white text-slate-700 px-4 py-2 rounded-lg text-sm hover:bg-slate-50"
        >
          <Download className="w-4 h-4" /> Export CSV
        </button>
      </div>

      {/* ── The period, which everything below answers to ── */}
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="flex gap-1 bg-slate-100 rounded-lg p-1">
          {([
            { key: 'month' as Mode, label: 'Month' },
            { key: 'ytd' as Mode, label: 'YTD' },
            { key: 'prior_year' as Mode, label: 'Prior Year' },
            { key: 'full_year' as Mode, label: 'Full Year' },
          ]).map(m => (
            <button
              key={m.key}
              onClick={() => setMode(m.key)}
              className={`px-5 py-2 rounded-md text-sm font-medium transition-colors ${
                mode === m.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === 'month' && (
          <div className="flex items-center gap-2">
            {/* The stepper carries the year with it, so walking back from
                January lands on the previous December and the select below
                follows. The select stays for jumps a stepper would make
                twelve clicks. */}
            <div className="border border-slate-200 rounded-lg px-1.5 py-1 bg-white">
              <MonthStepper
                value={`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`}
                onChange={m => {
                  setSelectedYear(Number(m.slice(0, 4)));
                  setSelectedMonth(Number(m.slice(5, 7)));
                }}
                min={`${Math.min(...yearOptions)}-01`}
                max={`${Math.max(...yearOptions)}-12`}
              />
            </div>
            <select
              value={selectedYear}
              onChange={e => setSelectedYear(parseInt(e.target.value))}
              className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white"
            >
              {yearOptions.map(y => <option key={y}>{y}</option>)}
            </select>
          </div>
        )}

        {mode === 'full_year' && (
          <select
            value={selectedYear}
            onChange={e => setSelectedYear(parseInt(e.target.value))}
            className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white"
          >
            {yearOptions.map(y => <option key={y}>{y}</option>)}
          </select>
        )}
      </div>

      {/* ── Which units the statement is of ──
          The same control the dashboard uses, and for the same reason: the
          chips choose who is in, and each one that is in gets a column, so
          picking the properties and reading them apart is one act. With a
          single property there is nothing to choose. */}
      {allEntries.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-6">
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
                  : 'border border-slate-200 text-slate-500 hover:border-slate-300 bg-white'
              }`}
            >
              {opt.label}
              <span className="ml-1.5 opacity-60">
                {allEntries.filter(e => opt.id === 'all' || (e.property.model ?? 'str') === opt.id).length}
              </span>
            </button>
          ))}
          {mixed && <span className="w-px h-4 bg-slate-200 mx-1" />}
          {ofModel.map(e => {
            const on = !hidden.has(e.property.id);
            return (
              <button
                key={e.property.id}
                onClick={() => setHidden(prev => {
                  const next = new Set(prev);
                  if (next.has(e.property.id)) next.delete(e.property.id);
                  else next.add(e.property.id);
                  return next;
                })}
                aria-pressed={on}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border bg-white transition-colors ${
                  on ? 'border-slate-200 text-slate-700' : 'border-slate-100 text-slate-300'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ background: on ? colorOf(e.property.id) : '#e2e8f0' }}
                />
                {e.property.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Monthly cash flow overview chart */}
      {statement && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm mb-6">
          <h2 className="font-semibold text-slate-800 mb-4 flex items-center gap-1.5">
            Monthly Cash Flow — {activeLabel}
            <InfoTip label="What this chart shows">
              After every cost including the whole mortgage payment — the same figure the dashboard reports.
            </InfoTip>
          </h2>
          <ResponsiveContainer width="100%" height={200}>
            <ComposedChart data={statement.months.map(m => ({
              name: MONTHS_SHORT[m.month - 1],
              netIncome: m.grossRevenue > 0 ? m.netIncome : null,
            }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} tickFormatter={axisMoney} width={62} />
              <Tooltip formatter={(v) => fmt(Number(v))} />
              <ReferenceLine y={0} stroke="#cbd5e1" />
              {/* Months outside the selected period are faded rather than
                  dropped: one bar is not a chart, and the point of keeping the
                  year on screen is to see the chosen window against it. */}
              <Bar dataKey="netIncome" name="Cash Flow" radius={[3, 3, 0, 0]}>
                {statement.months.map((m, i) => (
                  <Cell
                    key={i}
                    fill={m.netIncome >= 0 ? '#10b981' : '#ef4444'}
                    fillOpacity={inWindow(m.month) ? 1 : 0.2}
                  />
                ))}
              </Bar>
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mb-4">
        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide">{activeLabel}</span>
      </div>

      {allEntries.length <= 1 && activePnL && hasManualFigures && monthsWithBookings < pitiMonths && (
        <div className="border border-amber-200 rounded-xl px-4 py-3 mb-6 text-sm text-amber-900">
          <p className="font-semibold mb-0.5">{fetchYear} is partly a typed-in year</p>
          <p className="text-amber-800 leading-relaxed">
            This statement is built from bookings, and {fetchYear} has {monthsWithBookings} month
            {monthsWithBookings === 1 ? '' : 's'} of them. The figures driving the forecast for {fetchYear} were
            entered by hand and live with the forecast, not here — which is why the two do not agree. Import that
            year&rsquo;s earnings to see it in full.
          </p>
        </div>
      )}
      {allEntries.length <= 1 && activePnL && pitiOnEmptyMonths > 0 && mode !== 'month' && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 mb-6 text-sm text-slate-700">
          <p className="leading-relaxed">
            PITI is charged for all {pitiMonths} months of this period, {emptyPitiMonths} of which have no
            bookings — {fmt(pitiOnEmptyMonths)} of the total. If you did not own the property for those
            months, that much of the loss is not real.
          </p>
        </div>
      )}
      {allEntries.length > 1 && shown.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-8 text-center text-sm text-slate-400">
          No properties selected. Pick one above to see its statement.
        </div>
      )}
      {activePnL && <KPICards pnl={activePnL} />}
      {activePnL && (
        <PnLTable
          columns={columns.map(c => ({ ...c, pnl: c.pnl }))}
          total={activePnL}
          label={activeLabel}
          months={pitiMonths}
        />
      )}
    </div>
  );
}
