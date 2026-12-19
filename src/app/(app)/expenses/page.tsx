'use client';
import { useEffect, useState } from 'react';
import { Expense, ExpenseCategory, EXPENSE_CATEGORIES, RecurrenceFrequency, Settings } from '@/types';
import { format } from 'date-fns';
import { Plus, Pencil, Trash2, Check, X, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import MonthStepper from '@/components/MonthStepper';
import { RANGE_PRESETS, presetRange, type RangePreset, monthOf, monthRange, isoDate } from '@/lib/dateRange';
import {
  RECURRENCE_FREQUENCIES, DEFAULT_FREQUENCY, chargeableMonths, chargesIn, frequencyLabel,
  type Charge,
} from '@/lib/recurrence';
import InfoTip from '@/components/InfoTip';

const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

function byCategory(charges: Charge[]): Record<string, number> {
  return charges.map(c => c.expense).reduce((acc, e) => {
    acc[e.category] = (acc[e.category] ?? 0) + e.amount;
    return acc;
  }, {} as Record<string, number>);
}

function pct(value: number, total: number) {
  return total > 0 ? (value / total) * 100 : 0;
}

function changePct(curr: number, prev: number) {
  if (prev === 0) return curr > 0 ? Infinity : 0;
  return ((curr - prev) / prev) * 100;
}

function AnomalyBadge({ pctChange, inverse = false }: { pctChange: number; inverse?: boolean }) {
  const abs = Math.abs(pctChange);
  if (abs < 15) return null;
  const isIncrease = pctChange > 0;
  const isBad = inverse ? !isIncrease : isIncrease;
  if (abs >= 50) {
    return isBad
      ? <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded text-red-700"><TrendingUp className="w-2.5 h-2.5" />High</span>
      : <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded text-emerald-700"><TrendingDown className="w-2.5 h-2.5" />Low</span>;
  }
  return isBad
    ? <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded text-amber-700"><TrendingUp className="w-2.5 h-2.5" />Up</span>
    : <span className="ml-1.5 inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded text-emerald-600"><TrendingDown className="w-2.5 h-2.5" />Down</span>;
}

function AnalysisTable({
  current, prior, currentLabel, priorLabel, fmt,
}: {
  current: Charge[];
  prior: Charge[];
  currentLabel: string;
  priorLabel: string;
  fmt: (n: number) => string;
}) {
  const currBycat = byCategory(current);
  const prevBycat = byCategory(prior);
  const currTotal = current.reduce((s, c) => s + c.expense.amount, 0);
  const prevTotal = prior.reduce((s, c) => s + c.expense.amount, 0);

  const allCats = Array.from(new Set([
    ...Object.keys(currBycat),
    ...Object.keys(prevBycat),
  ])).sort((a, b) => (currBycat[b] ?? 0) - (currBycat[a] ?? 0));

  if (allCats.length === 0) return null;

  const totalChange = changePct(currTotal, prevTotal);

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[640px]">
        <thead>
          <tr className="text-xs text-slate-400 font-semibold uppercase tracking-wide border-b border-slate-100">
            <th className="text-left py-2 pr-4">Category</th>
            <th className="text-right py-2 px-3">{currentLabel}</th>
            <th className="text-right py-2 px-3">% of Total</th>
            <th className="text-right py-2 px-3">{priorLabel}</th>
            <th className="text-right py-2 px-3">% of Total</th>
            <th className="text-right py-2 pl-3">Change</th>
          </tr>
        </thead>
        <tbody>
          {allCats.map(cat => {
            const curr = currBycat[cat] ?? 0;
            const prev = prevBycat[cat] ?? 0;
            const chg = changePct(curr, prev);
            const label = EXPENSE_CATEGORIES.find(c => c.value === cat)?.label ?? cat;
            const isNew = prev === 0 && curr > 0;
            const isGone = curr === 0 && prev > 0;
            return (
              <tr key={cat} className="border-b border-slate-50 hover:bg-slate-50">
                <td className="py-2.5 pr-4 text-slate-700 font-medium">
                  {label}
                  {isNew && <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded text-amber-700">New</span>}
                  {isGone && <span className="ml-1.5 text-[10px] font-semibold px-1.5 py-0.5 rounded text-slate-500">Gone</span>}
                </td>
                <td className="py-2.5 px-3 text-right font-medium text-slate-800">{curr > 0 ? fmt(curr) : '—'}</td>
                <td className="py-2.5 px-3 text-right text-slate-500">{curr > 0 ? `${pct(curr, currTotal).toFixed(1)}%` : '—'}</td>
                <td className="py-2.5 px-3 text-right text-slate-400">{prev > 0 ? fmt(prev) : '—'}</td>
                <td className="py-2.5 px-3 text-right text-slate-400">{prev > 0 ? `${pct(prev, prevTotal).toFixed(1)}%` : '—'}</td>
                <td className="py-2.5 pl-3 text-right">
                  {!isNew && !isGone && (
                    <span className={`font-semibold ${chg > 0 ? 'text-red-600' : chg < 0 ? 'text-emerald-600' : 'text-slate-400'}`}>
                      {chg === 0 ? <Minus className="w-3.5 h-3.5 inline" /> : `${chg > 0 ? '+' : ''}${isFinite(chg) ? chg.toFixed(1) : '—'}%`}
                    </span>
                  )}
                  {!isNew && !isGone && <AnomalyBadge pctChange={chg} />}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-200 font-bold">
            <td className="py-2.5 pr-4 text-slate-800">Total</td>
            <td className="py-2.5 px-3 text-right text-slate-900">{fmt(currTotal)}</td>
            <td className="py-2.5 px-3 text-right text-slate-400">100%</td>
            <td className="py-2.5 px-3 text-right text-slate-500">{prevTotal > 0 ? fmt(prevTotal) : '—'}</td>
            <td className="py-2.5 px-3 text-right text-slate-400">{prevTotal > 0 ? '100%' : '—'}</td>
            <td className="py-2.5 pl-3 text-right">
              {prevTotal > 0 && (
                <span className={`font-semibold ${totalChange > 0 ? 'text-red-600' : totalChange < 0 ? 'text-emerald-600' : 'text-slate-400'}`}>
                  {totalChange > 0 ? '+' : ''}{totalChange.toFixed(1)}%
                </span>
              )}
              {prevTotal > 0 && <AnomalyBadge pctChange={totalChange} />}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

interface FormState {
  date: string;
  category: ExpenseCategory;
  description: string;
  amount: string;
  recurring: boolean;
  recurrenceFrequency: RecurrenceFrequency;
  recurrenceEnd: string;
}

function emptyForm(): FormState {
  return {
    date: new Date().toISOString().slice(0, 10),
    category: 'cleaning',
    description: '',
    amount: '',
    recurring: false,
    recurrenceFrequency: DEFAULT_FREQUENCY,
    recurrenceEnd: '',
  };
}

function ExpenseForm({ f, onChange, onSave, onCancel, submitLabel = 'Add', series = false }: {
  f: FormState;
  onChange: (patch: Partial<FormState>) => void;
  onSave: () => void;
  onCancel: () => void;
  submitLabel?: string;
  /** Editing a cost that repeats: every charge of it changes together. */
  series?: boolean;
}) {
  const [attempted, setAttempted] = useState(false);
  const err = {
    description: attempted && !f.description,
    amount: attempted && !f.amount,
  };

  function handleSave() {
    setAttempted(true);
    if (!f.amount || !f.date || !f.description) return;
    onSave();
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <div>
        <label className="text-xs text-slate-500 block mb-1">Date</label>
        <input type="date" value={f.date} onChange={e => onChange({ date: e.target.value })}
          className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2" />
      </div>
      <div>
        <label className="text-xs text-slate-500 block mb-1">Category</label>
        <select value={f.category} onChange={e => onChange({ category: e.target.value as ExpenseCategory })}
          className="w-full text-sm border border-slate-200 rounded-lg px-3 py-2">
          {EXPENSE_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <div>
        <label className="text-xs text-slate-500 block mb-1">
          Description {err.description && <span className="text-red-500 ml-1">required</span>}
        </label>
        <input type="text" value={f.description} onChange={e => onChange({ description: e.target.value })}
          placeholder="e.g. April electric bill"
          className={`w-full text-sm border rounded-lg px-3 py-2 ${err.description ? 'border-red-400 ' : 'border-slate-200'}`} />
      </div>
      <div>
        <label className="text-xs text-slate-500 block mb-1">
          Amount ($) {err.amount && <span className="text-red-500 ml-1">required</span>}
        </label>
        <input type="number" value={f.amount} onChange={e => onChange({ amount: e.target.value })}
          placeholder="0.00" min="0" step="0.01"
          className={`w-full text-sm border rounded-lg px-3 py-2 ${err.amount ? 'border-red-400 ' : 'border-slate-200'}`} />
      </div>
      {/* Whether it repeats is the first thing to say about a cost, not a
          checkbox under the fields: a five-year commitment entered as a
          one-off is wrong in a way nothing downstream can correct. */}
      <div className="col-span-2 md:col-span-4 flex flex-wrap items-end gap-4">
        <div>
          <label className="text-xs text-slate-500 block mb-1">How often</label>
          <div className="flex gap-1 bg-slate-100 rounded-lg p-1">
            <button
              type="button"
              onClick={() => onChange({ recurring: false })}
              aria-pressed={!f.recurring}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                !f.recurring ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Just once
            </button>
            {RECURRENCE_FREQUENCIES.map(o => (
              <button
                key={o.id}
                type="button"
                onClick={() => onChange({ recurring: true, recurrenceFrequency: o.id })}
                aria-pressed={f.recurring && f.recurrenceFrequency === o.id}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  f.recurring && f.recurrenceFrequency === o.id
                    ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {o.short}
              </button>
            ))}
          </div>
        </div>
        {f.recurring && (
          <div>
            <label className="text-xs text-slate-500 mb-1 flex items-center gap-1">
              Until (optional)
              <InfoTip label="How a repeat is charged">
                Charged in the month of the date above, then every{' '}
                {f.recurrenceFrequency === 'monthly' ? 'month'
                  : f.recurrenceFrequency === 'quarterly' ? 'three months' : 'year'} after it.
                Leave this empty and it carries on until you say otherwise.
              </InfoTip>
            </label>
            <input type="date" value={f.recurrenceEnd} onChange={e => onChange({ recurrenceEnd: e.target.value })}
              className="text-sm border border-slate-200 rounded-lg px-3 py-2" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2 col-span-2 md:col-span-4">
        <button onClick={handleSave}
          className="flex items-center gap-1.5 bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-emerald-700">
          <Check className="w-3.5 h-3.5" /> {submitLabel}
        </button>
        <button onClick={onCancel}
          className="flex items-center gap-1.5 border border-slate-200 px-4 py-2 rounded-lg text-sm hover:bg-slate-50">
          <X className="w-3.5 h-3.5" /> Cancel
        </button>
        {series && (
          <p className="text-xs text-slate-400 ml-1">
            This cost repeats — the change applies to every month it is charged in.
          </p>
        )}
      </div>
    </div>
  );
}

export default function ExpensesPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [allExpenses, setAllExpenses] = useState<Expense[]>([]);
  // The range drives the list; the year it lands in still drives the YoY
  // comparison and bulk entry, which are inherently year-based.
  const [preset, setPreset] = useState<RangePreset>('month');
  const [range, setRange] = useState(() => presetRange('month'));
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [editId, setEditId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(emptyForm());
  const [analysisTab, setAnalysisTab] = useState<'yoy' | 'mom'>('yoy');

  // Bulk entry state
  // The month grid is the page's primary surface: one month, one column of
  // amounts, one save.
  const [showAnalysis, setShowAnalysis] = useState(false);

  const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: settings?.currency ?? 'USD',
      maximumFractionDigits: 0,
    }).format(n);

  // A range ending in 2026 analyses 2026 against 2025. An unbounded range has
  // no year of its own, so fall back to the current one.
  const activeYear = range.to ? Number(range.to.slice(0, 4)) : new Date().getFullYear();
  const filterYear = String(activeYear);

  // One fetch for everything; the year slices below are derived, not refetched.
  async function load() {
    const res = await fetch('/api/expenses?year=all');
    const data = await res.json();
    setAllExpenses(Array.isArray(data) ? data : []);
  }

  useEffect(() => {
    load();
    fetch('/api/settings').then(r => r.json()).then(setSettings);
  }, []);

  function applyPreset(id: Exclude<RangePreset, 'custom'>) {
    setPreset(id);
    setRange(presetRange(id));
  }

  /** Which month the window sits in, once it is a single whole month. */
  const shownMonth = monthOf(range);

  function stepMonth(month: string) {
    setPreset('month');
    setRange(monthRange(month));
  }

  function setBound(key: 'from' | 'to', value: string) {
    setPreset('custom');
    setRange(r => ({ ...r, [key]: value }));
  }

  /** Every month of a year, for the slices the analysis works against. */
  const monthsOfYear = (y: number) =>
    Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);

  // Charges, not records. A recurring cost is one record and many charges, and
  // every total here is of a period — so counting records said a five-year
  // commitment entered in April was a single April expense, and nothing at all
  // in the years after it.
  const expenses = chargesIn(allExpenses, monthsOfYear(activeYear));
  const prevExpenses = chargesIn(allExpenses, monthsOfYear(activeYear - 1));

  // A recurring cost appears in the range once for every month it is charged
  // in: a monthly bill begun in January has nine lines in a September-ending
  // range, an annual one has the month it actually falls in.
  const visible = chargesIn(allExpenses, chargeableMonths(range, allExpenses, isoDate(new Date())));

  // Named, not labelled: "December 2026" beats "month" for a window you have
  // just stepped to
  const rangeLabel = shownMonth
    ? `${MONTHS_SHORT[Number(shownMonth.slice(5, 7)) - 1]} ${shownMonth.slice(0, 4)}`
    : preset === 'all'
      ? 'all time'
      : preset === 'ytd'
        ? `${new Date().getFullYear()} to date`
        : preset === 'last12'
          ? 'the last 12 months'
          : `${range.from || '…'} to ${range.to || '…'}`;

  async function addExpense() {
    await fetch('/api/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: form.date,
        category: form.category,
        description: form.description,
        amount: parseFloat(form.amount) || 0,
        recurring: form.recurring,
        recurrenceFrequency: form.recurring ? form.recurrenceFrequency : undefined,
        recurrenceEnd: form.recurring && form.recurrenceEnd ? form.recurrenceEnd : undefined,
      }),
    });
    setShowAdd(false);
    setForm(emptyForm());
    load();
  }

  async function saveEdit(id: string) {
    await fetch(`/api/expenses/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: editForm.date,
        category: editForm.category,
        description: editForm.description,
        amount: parseFloat(editForm.amount) || 0,
        recurring: editForm.recurring,
        recurrenceFrequency: editForm.recurring ? editForm.recurrenceFrequency : undefined,
        recurrenceEnd: editForm.recurring && editForm.recurrenceEnd ? editForm.recurrenceEnd : null,
      }),
    });
    setEditId(null);
    load();
  }

  async function deleteExpense(id: string) {
    if (!confirm('Delete this expense?')) return;
    await fetch(`/api/expenses/${id}`, { method: 'DELETE' });
    load();
  }

  function startEdit(e: Expense) {
    setEditId(e.id);
    setEditForm({
      date: e.date,
      category: e.category,
      description: e.description,
      amount: String(e.amount),
      recurring: e.recurring ?? false,
      recurrenceFrequency: e.recurrenceFrequency ?? DEFAULT_FREQUENCY,
      recurrenceEnd: e.recurrenceEnd ?? '',
    });
  }

  // Footer totals summarise the table below, so they follow the range filter
  const totalsByCategory = visible.reduce((acc, c) => {
    acc[c.expense.category] = (acc[c.expense.category] ?? 0) + c.expense.amount;
    return acc;
  }, {} as Record<string, number>);
  const grandTotal = visible.reduce((s, c) => s + c.expense.amount, 0);

  const pitiMonthly = settings?.monthlyPITI ?? 0;
  /** The row the edit form takes the place of. */
  const editingAt = editId ? visible.findIndex(c => c.expense.id === editId) : -1;

  return (
    <div className="max-w-5xl mx-auto">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Expenses</h1>
          {/* Charges, which is what the list below counts: one record billed
              monthly is many charges, and saying "3 entries" of it was the
              whole misunderstanding. */}
          <p className="text-slate-500 text-sm mt-1">
            {visible.length} {visible.length === 1 ? 'charge' : 'charges'} · {rangeLabel}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => { setShowAdd(v => !v); setForm(emptyForm()); }}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm border transition-colors ${showAdd ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}
          >
            <Plus className="w-4 h-4" /> Add expense
          </button>
        </div>
      </div>

      {/* ── The one way in: a cost, and how often it is charged ── */}
      {showAdd && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6 shadow-sm">
          <h2 className="font-semibold text-slate-800 mb-4">New Expense</h2>
          <ExpenseForm
            f={form}
            onChange={patch => setForm(p => ({ ...p, ...patch }))}
            onSave={addExpense}
            onCancel={() => { setShowAdd(false); setForm(emptyForm()); }}
            submitLabel="Add Expense"
          />
        </div>
      )}

      {/* Date range filter */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-sm mb-6 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {RANGE_PRESETS.map(p => (
            <button
              key={p.id}
              onClick={() => applyPreset(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                preset === p.id
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 text-slate-600 hover:border-emerald-300'
              }`}
            >
              {p.label}
            </button>
          ))}
          {shownMonth && (
            <div className="ml-1 pl-2 border-l border-slate-200">
              <MonthStepper value={shownMonth} onChange={stepMonth} />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 lg:ml-auto">
          <input
            type="date"
            value={range.from}
            onChange={e => setBound('from', e.target.value)}
            className="text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
            aria-label="From date"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            value={range.to}
            onChange={e => setBound('to', e.target.value)}
            className="text-sm border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700"
            aria-label="To date"
          />
          {preset === 'custom' && (
            <button
              onClick={() => applyPreset('all')}
              className="p-1.5 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              title="Clear date range"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Category</th>
              <th className="px-4 py-3 font-medium">Description</th>
              <th className="px-4 py-3 font-medium text-right">Amount</th>
              <th className="px-4 py-3 font-medium w-16" />
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={5} className="text-center py-12 text-slate-400">
                  {allExpenses.length === 0 ? (
                    'No expenses yet. Add variable expenses above; PITI is set via the pencil above.'
                  ) : (
                    <>
                      No expenses in this date range.{' '}
                      <button onClick={() => applyPreset('all')} className="text-emerald-600 underline">
                        Show all {allExpenses.length}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ) : visible.map((c: Charge, i: number) => {
              const e = c.expense;
              // A series is one record billed many times, so every charge of
              // it edits and deletes the same thing — and the key has to be
              // the charge, not the record, or React sees nine of one row.
              const key = `${e.id}:${c.date}`;
              // Editing a series opens one form, on the first charge of it in
              // this window, and its other charges stand down while it is
              // open: the form edits the record, and nine copies of it — or,
              // as it was, none at all — is not what the pencil promises.
              if (editId === e.id && i !== editingAt) return null;
              return editId === e.id ? (
                <tr key={key} className="border-b border-slate-100 ">
                  <td colSpan={5} className="px-4 py-3">
                    <ExpenseForm
                      f={editForm}
                      onChange={patch => setEditForm(p => ({ ...p, ...patch }))}
                      onSave={() => saveEdit(e.id)}
                      onCancel={() => setEditId(null)}
                      submitLabel="Update"
                      series={Boolean(e.recurring)}
                    />
                  </td>
                </tr>
              ) : (
                <tr key={key} className="border-b border-slate-50 hover:bg-slate-50">
                  <td className="px-4 py-3 text-slate-600">{format(new Date(`${c.date}T12:00:00`), 'MMM d, yyyy')}</td>
                  <td className="px-4 py-3 capitalize text-slate-700">
                    {EXPENSE_CATEGORIES.find(x => x.value === e.category)?.label ?? e.category}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    {e.description}
                    {e.recurring && (
                      <span className="ml-2 text-[10px] uppercase tracking-wide text-blue-600 px-1.5 py-0.5 rounded">
                        {frequencyLabel(e)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-red-600">({fmt(e.amount)})</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => startEdit(e)}
                        title={c.repeat ? 'Edit the whole series' : undefined}
                        className="p-1.5 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-600">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => deleteExpense(e.id)}
                        title={c.repeat ? 'Delete the whole series' : undefined}
                        className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-500">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {expenses.length > 0 && (
            <tfoot>
              {Object.entries(totalsByCategory).sort(([,a],[,b]) => b - a).map(([cat, total]) => (
                <tr key={cat} className="border-t border-slate-100 text-xs text-slate-500">
                  <td colSpan={3} className="px-4 py-1.5 pl-8">
                    {EXPENSE_CATEGORIES.find(c => c.value === cat)?.label ?? cat}
                  </td>
                  <td className="px-4 py-1.5 text-right text-slate-500">({fmt(total)})</td>
                  <td />
                </tr>
              ))}
              <tr className="border-t-2 border-red-200 font-bold">
                <td colSpan={3} className="px-4 py-3 text-slate-800">Total Operating Expenses</td>
                <td className="px-4 py-3 text-right text-red-700 text-base">({fmt(grandTotal)})</td>
                <td />
              </tr>
              {/* The mortgage is a cost of carrying the property rather than
                  of running it, so it is named here and left out of the
                  total above, as it is on the statement. */}
              {pitiMonthly > 0 && (
                <tr className="text-xs text-slate-400">
                  <td colSpan={3} className="px-4 py-2">
                    Mortgage (PITI), not an operating expense
                    <a href="/settings" className="ml-1.5 text-emerald-600 underline">edit</a>
                  </td>
                  <td className="px-4 py-2 text-right">{fmt(pitiMonthly)}/mo</td>
                  <td />
                </tr>
              )}
            </tfoot>
          )}
        </table>
      </div>

      {/* ── Analysis: a check you run, not the main event ── */}
      <div className="mt-6">
        <button
          onClick={() => setShowAnalysis(v => !v)}
          className="flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-800"
        >
          <span className="text-xs">{showAnalysis ? '▾' : '▸'}</span> Expense Analysis
        </button>
        {showAnalysis && (
          <div className="mt-3">
      {/* Expense Analysis */}
      {expenses.length > 0 && filterYear !== 'all' && (() => {
        const now = new Date();
        const thisMonthIdx = now.getMonth();
        const prevMonthIdx = thisMonthIdx === 0 ? 11 : thisMonthIdx - 1;
        const prevMonthYear = thisMonthIdx === 0 ? String(parseInt(filterYear) - 1) : filterYear;

        const monthKey = (y: string, idx: number) => `${y}-${String(idx + 1).padStart(2, '0')}`;
        const currMonthExpenses = chargesIn(allExpenses, [monthKey(filterYear, thisMonthIdx)]);
        const priorMonthExpenses = chargesIn(allExpenses, [monthKey(prevMonthYear, prevMonthIdx)]);

        return (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold text-slate-800">Expense Analysis</h2>
              <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
                <button
                  onClick={() => setAnalysisTab('yoy')}
                  className={`text-xs font-medium px-3 py-1.5 rounded-md transition-colors ${analysisTab === 'yoy' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  Year over Year
                </button>
                <button
                  onClick={() => setAnalysisTab('mom')}
                  className={`text-xs font-medium px-3 py-1.5 rounded-md transition-colors ${analysisTab === 'mom' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                  Month over Month
                </button>
              </div>
            </div>

            {analysisTab === 'yoy' ? (
              <AnalysisTable
                current={expenses}
                prior={prevExpenses}
                currentLabel={filterYear}
                priorLabel={String(parseInt(filterYear) - 1)}
                fmt={fmt}
              />
            ) : (
              <AnalysisTable
                current={currMonthExpenses}
                prior={priorMonthExpenses}
                currentLabel={MONTHS_SHORT[thisMonthIdx]}
                priorLabel={`${MONTHS_SHORT[prevMonthIdx]}${prevMonthYear !== filterYear ? ` '${prevMonthYear.slice(2)}` : ''}`}
                fmt={fmt}
              />
            )}

            <p className="text-xs text-slate-400 mt-3">
              <span className="inline-flex items-center gap-1 text-amber-700 px-1.5 py-0.5 rounded mr-2">↑ Up</span>
              ≥15% increase &nbsp;
              <span className="inline-flex items-center gap-1 text-red-700 px-1.5 py-0.5 rounded mr-2">↑ High</span>
              ≥50% increase &nbsp;
              <span className="inline-flex items-center gap-1 text-emerald-700 px-1.5 py-0.5 rounded mr-2">↓ Down/Low</span>
              decrease
            </p>
          </div>
        );
      })()}

          </div>
        )}
      </div>

    </div>
  );
}