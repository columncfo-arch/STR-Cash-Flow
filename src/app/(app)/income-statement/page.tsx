'use client';
import MonthStepper from '@/components/MonthStepper';
import { useEffect, useState } from 'react';
import { AnnualStatement, MonthlyStatement, Platform, PnLSummary, Settings } from '@/types';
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

  const netRevenue = grossRevenue - platformFees - fastPayFees - taxRemitted - refunds;
  const operatingIncome = netRevenue - totalOperatingExpenses;
  // Profit after what the property costs to carry; cash flow after the principal
  // repayment on top, which is equity rather than an expense
  const netProfit = operatingIncome - mortgageInterest - mortgageTaxesInsurance;
  const netIncome = operatingIncome - piti;

  return {
    grossRevenue, leaseRevenue, platformFees, fastPayFees, taxRemitted, refunds, netRevenue,
    expensesByCategory, ownerTaxes, capitalExpenses, totalOperatingExpenses,
    operatingIncome, piti,
    mortgageInterest, mortgagePrincipal, mortgageTaxesInsurance,
    netProfit, netIncome,
    totalNights,
    avgOccupancy: months.length ? totalOccupancy / months.length : 0,
    byPlatform,
  };
}

export default function IncomeStatementPage() {
  const [statement, setStatement] = useState<AnnualStatement | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [years, setYears] = useState<number[]>([]);
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth() + 1);
  const [mode, setMode] = useState<Mode>('ytd');
  const today = new Date();
  const currentMonthIdx = getMonth(today);
  const currentYear = getYear(today);

  const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: settings?.currency ?? 'USD',
      maximumFractionDigits: 0,
    }).format(n);

  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then(setSettings);
  }, []);

  const fetchYear = mode === 'prior_year' ? currentYear - 1
    : mode === 'ytd' ? currentYear
    : selectedYear;

  useEffect(() => {
    fetch(`/api/income-statement?year=${fetchYear}`)
      .then(r => r.json())
      .then(d => {
        setStatement(d.statement);
        const available = d.years as number[];
        if (!available.includes(fetchYear)) available.push(fetchYear);
        setYears(available.sort((a, b) => b - a));
      });
  }, [fetchYear]);

  // Slice of months to display based on selected mode
  const activeMonthsSlice: MonthlyStatement[] = statement
    ? mode === 'month'
      ? ([statement.months[selectedMonth - 1]].filter(Boolean) as MonthlyStatement[])
      : mode === 'ytd'
      ? statement.months.slice(0, currentMonthIdx + 1)
      : statement.months
    : [];

  function PnLTable({ pnl, label, months: monthCount }: { pnl: ReturnType<typeof sumMonths>; label: string; months: number }) {
    const hasData = pnl.grossRevenue > 0 || pnl.totalOperatingExpenses > 0 || pnl.piti > 0;
    const hasFees = pnl.platformFees > 0;
    const hasFastPayFees = pnl.fastPayFees > 0;
    const hasTaxRemitted = pnl.taxRemitted > 0;
    const hasRefunds = pnl.refunds > 0;
    const hasExpenses = pnl.totalOperatingExpenses > 0;
    const hasPITI = pnl.piti > 0;
    // Only separate interest from principal when the loan settings support it;
    // otherwise the payment stays one line rather than an invented split.
    const splitDerived = pnl.mortgagePrincipal > 0 || pnl.mortgageInterest > 0;

    function Row({ label: l, value, indent = false, bold = false, accent = false, negative = false, separator = false }: {
      label: string; value: number; indent?: boolean; bold?: boolean; accent?: boolean; negative?: boolean; separator?: boolean;
    }) {
      return (
        <tr className={`${separator ? 'border-t-2 border-slate-200' : 'border-t border-slate-50'} ${bold ? 'font-semibold' : ''}`}>
          <td className={`px-4 py-2 text-slate-700 ${indent ? 'pl-8 text-slate-500 text-sm' : ''}`}>{l}</td>
          <td className={`px-4 py-2 text-right ${
            accent ? (value >= 0 ? 'text-emerald-700' : 'text-red-600') :
            negative ? 'text-red-500' :
            bold ? 'text-slate-800' : 'text-slate-600'
          } ${bold ? 'text-base' : 'text-sm'}`}>
            {negative || value < 0 ? `(${fmt(Math.abs(value))})` : fmt(value)}
          </td>
        </tr>
      );
    }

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
        <table className="w-full">
          <tbody>
            {/* Revenue */}
            <tr className="border-t border-slate-100">
              <td colSpan={2} className="px-4 pt-3 pb-1 text-xs font-semibold text-slate-400 uppercase tracking-wide">Revenue</td>
            </tr>
            <Row label="Gross Revenue" value={pnl.grossRevenue} />
            {PLATFORMS.filter(p => pnl.byPlatform[p].income > 0)
              .sort((a, b) => pnl.byPlatform[b].income - pnl.byPlatform[a].income)
              .map(p => (
                <Row key={p} label={platformLabel(p)} value={pnl.byPlatform[p].income} indent />
              ))}
            {pnl.leaseRevenue > 0 && <Row label="Rent" value={pnl.leaseRevenue} indent />}
            {hasFees && <Row label="Platform Fees" value={pnl.platformFees} indent negative />}
            {hasFastPayFees && <Row label="Fast Pay Fees" value={pnl.fastPayFees} indent negative />}
            {hasTaxRemitted && <Row label="Tax Remitted by Platform" value={pnl.taxRemitted} indent negative />}
            {hasRefunds && <Row label="Guest Refunds" value={pnl.refunds} indent negative />}
            <Row label="Net Revenue" value={pnl.netRevenue} bold separator accent />

            {/* Operating expenses */}
            {hasExpenses && (
              <>
                <tr>
                  <td colSpan={2} className="px-4 pt-3 pb-1 text-xs font-semibold text-slate-400 uppercase tracking-wide border-t border-slate-100">Operating Expenses</td>
                </tr>
                {pnl.expensesByCategory.cleaning > 0 && <Row label="Cleaning" value={pnl.expensesByCategory.cleaning} indent negative />}
                {pnl.expensesByCategory.electric > 0 && <Row label="Electric" value={pnl.expensesByCategory.electric} indent negative />}
                {pnl.expensesByCategory.water > 0 && <Row label="Water" value={pnl.expensesByCategory.water} indent negative />}
                {pnl.expensesByCategory.internet > 0 && <Row label="Internet" value={pnl.expensesByCategory.internet} indent negative />}
                {pnl.expensesByCategory.yard_care > 0 && <Row label="Yard Care" value={pnl.expensesByCategory.yard_care} indent negative />}
                {pnl.expensesByCategory.supplies > 0 && <Row label="Supplies" value={pnl.expensesByCategory.supplies} indent negative />}
                {pnl.expensesByCategory.maintenance > 0 && <Row label="Maintenance" value={pnl.expensesByCategory.maintenance} indent negative />}
                {pnl.expensesByCategory.other > 0 && <Row label="Other" value={pnl.expensesByCategory.other} indent negative />}
                {pnl.ownerTaxes > 0 && <Row label="Lodging Tax (Owner Remits)" value={pnl.ownerTaxes} indent negative />}
                <Row label="Total Operating Expenses" value={pnl.totalOperatingExpenses} bold separator negative />
              </>
            )}

            <Row label="Operating Income" value={pnl.operatingIncome} bold separator accent />

            {/* PITI, split into what it costs and what it buys. Principal
                repayment is not an expense — it is cash moving into equity — so
                it sits below net income rather than inside it. */}
            {hasPITI && (
              <>
                <tr>
                  <td colSpan={2} className="px-4 pt-3 pb-1 text-xs font-semibold text-slate-400 uppercase tracking-wide border-t border-slate-100">
                    Cost of Carrying the Property
                  </td>
                </tr>
                {splitDerived ? (
                  <>
                    <Row label={`Mortgage Interest (${monthCount} mo)`} value={pnl.mortgageInterest} indent negative />
                    <Row label={`Taxes, Insurance & Escrow (${monthCount} mo)`} value={pnl.mortgageTaxesInsurance} indent negative />
                  </>
                ) : (
                  <Row label={`PITI (${monthCount} mo × ${fmt(settings?.monthlyPITI ?? 0)})`} value={pnl.piti} indent negative />
                )}
              </>
            )}

            <Row label="Net Income" value={pnl.netProfit} bold separator accent />

            {hasPITI && splitDerived && (
              <>
                <tr>
                  <td colSpan={2} className="px-4 pt-3 pb-1 text-xs font-semibold text-slate-400 uppercase tracking-wide border-t border-slate-100">
                    Cash Flow
                  </td>
                </tr>
                <Row label={`Principal Repaid (${monthCount} mo, equity built)`} value={pnl.mortgagePrincipal} indent negative />
                <Row label="Cash Flow" value={pnl.netIncome} bold separator accent />
              </>
            )}
            {hasPITI && !splitDerived && (
              <Row label="Cash Flow" value={pnl.netIncome} bold separator accent />
            )}

            {/* Capital spend is not an operating expense: it buys an asset
                rather than running one, so it sits below every total and is
                excluded from NOI. */}
            {pnl.capitalExpenses > 0 && (
              <>
                <tr>
                  <td colSpan={2} className="px-4 pt-3 pb-1 text-xs font-semibold text-slate-400 uppercase tracking-wide border-t border-slate-100">
                    Capital Expenditures (excluded from NOI)
                  </td>
                </tr>
                <Row label="Capital Expenditures" value={pnl.capitalExpenses} indent negative />
              </>
            )}
          </tbody>
        </table>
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

  function exportCSV(pnl: ReturnType<typeof sumMonths>, label: string) {
    const rows = [
      [label + ' — P&L'],
      [],
      ['REVENUE'],
      ['Gross Revenue', pnl.grossRevenue.toFixed(2)],
      ...(pnl.leaseRevenue > 0 ? [['Rent', pnl.leaseRevenue.toFixed(2)]] : []),
      ['Platform Fees', (-pnl.platformFees).toFixed(2)],
      ['Guest Refunds', (-pnl.refunds).toFixed(2)],
      ['Net Revenue', pnl.netRevenue.toFixed(2)],
      [],
      ['OPERATING EXPENSES'],
      ['Cleaning', (-pnl.expensesByCategory.cleaning).toFixed(2)],
      ['Electric', (-pnl.expensesByCategory.electric).toFixed(2)],
      ['Water', (-pnl.expensesByCategory.water).toFixed(2)],
      ['Internet', (-pnl.expensesByCategory.internet).toFixed(2)],
      ['Yard Care', (-pnl.expensesByCategory.yard_care).toFixed(2)],
      ['Supplies', (-pnl.expensesByCategory.supplies).toFixed(2)],
      ['Maintenance', (-pnl.expensesByCategory.maintenance).toFixed(2)],
      ['Other', (-pnl.expensesByCategory.other).toFixed(2)],
      ['Total Operating Expenses', (-pnl.totalOperatingExpenses).toFixed(2)],
      [],
      ['Operating Income', pnl.operatingIncome.toFixed(2)],
      [],
      ['Mortgage Interest', (-pnl.mortgageInterest).toFixed(2)],
      ['Taxes, Insurance & Escrow', (-pnl.mortgageTaxesInsurance).toFixed(2)],
      ['Net Income', pnl.netProfit.toFixed(2)],
      [],
      ['Principal Repaid (equity built)', (-pnl.mortgagePrincipal).toFixed(2)],
      ['Cash Flow', pnl.netIncome.toFixed(2)],
    ];
    const csv = rows.map(r => r.join(',')).join('\n');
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
          <p className="text-slate-500 text-sm mt-1">{settings?.propertyName}</p>
        </div>
        <button
          onClick={() => activePnL && exportCSV(activePnL, activeLabel)}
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

      {activePnL && hasManualFigures && monthsWithBookings < pitiMonths && (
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
      {activePnL && pitiOnEmptyMonths > 0 && mode !== 'month' && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 mb-6 text-sm text-slate-700">
          <p className="leading-relaxed">
            PITI is charged for all {pitiMonths} months of this period, {emptyPitiMonths} of which have no
            bookings — {fmt(pitiOnEmptyMonths)} of the total. If you did not own the property for those
            months, that much of the loss is not real.
          </p>
        </div>
      )}
      {activePnL && <KPICards pnl={activePnL} />}
      {activePnL && <PnLTable pnl={activePnL} label={activeLabel} months={pitiMonths} />}
    </div>
  );
}
