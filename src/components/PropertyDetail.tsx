'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Plus, Trash2, Wand2 } from 'lucide-react';
import DashboardClient from '@/app/(app)/DashboardClient';
import InfoTip from '@/components/InfoTip';
import { PLAN_LAYERS, proposePlan, type PlanBasis } from '@/lib/plan';
import { RECURRENCE_FREQUENCIES, frequencyLabel, everyMonths } from '@/lib/recurrence';
import {
  EXPENSE_CATEGORIES, type Account, type AnnualStatement, type Expense,
  type ExpenseCategory, type PropertyPlan, type RecurrenceFrequency, type Settings,
} from '@/types';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/** A labelled control, with the note that says what the number is for. */
function Field({ label, tip, children, wide }: {
  label: string; tip?: string; children: React.ReactNode; wide?: boolean;
}) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <label className="text-xs text-slate-500 mb-1 flex items-center gap-1">
        {label}
        {tip && <InfoTip label={label}>{tip}</InfoTip>}
      </label>
      {children}
    </div>
  );
}

const inputClass = 'w-full text-sm border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-emerald-400';

/**
 * A number that is saved when you leave it.
 *
 * Uncontrolled on purpose: the value only ever changes from this field's own
 * commit, so re-seeding it from props would fight whatever is being typed.
 * An empty box commits `undefined` — "not set" is a real answer and is not the
 * same as zero.
 */
function NumberInput({ value, onCommit, placeholder, step }: {
  value: number | undefined;
  onCommit: (v: number | undefined) => void;
  placeholder?: string;
  step?: string;
}) {
  const [draft, setDraft] = useState(value == null ? '' : String(value));
  return (
    <input
      type="number" step={step} value={draft} placeholder={placeholder} className={inputClass}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => {
        const raw = draft.trim();
        if (raw === '') return onCommit(undefined);
        const n = parseFloat(raw);
        if (!Number.isNaN(n)) onCommit(n);
      }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

function TextInput({ value, onCommit, placeholder, type = 'text' }: {
  value: string | undefined;
  onCommit: (v: string | undefined) => void;
  placeholder?: string;
  type?: string;
}) {
  const [draft, setDraft] = useState(value ?? '');
  return (
    <input
      type={type} value={draft} placeholder={placeholder} className={inputClass}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => onCommit(draft.trim() === '' ? undefined : draft.trim())}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

function Card({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
      <div className="px-5 py-3 border-b border-slate-100">
        <h2 className="text-xs uppercase tracking-wide text-slate-900 font-semibold">{title}</h2>
        {note && <p className="text-xs text-slate-400 mt-1 leading-relaxed">{note}</p>}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** A year's worth of figures, as the plan tool reads them. */
function basisOf(s: AnnualStatement | null): PlanBasis | null {
  if (!s) return null;
  return {
    grossRevenue: s.grossRevenue,
    netRevenue: s.netRevenue,
    operatingIncome: s.operatingIncome,
    netIncome: s.netIncome,
    piti: s.piti,
  };
}

export default function PropertyDetail({ propertyId }: { propertyId: string }) {
  const year = new Date().getFullYear();

  const [settings, setSettings] = useState<Settings | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [thisYear, setThisYear] = useState<AnnualStatement | null>(null);
  const [lastYear, setLastYear] = useState<AnnualStatement | null>(null);

  const scoped = (path: string) =>
    `${path}${path.includes('?') ? '&' : '?'}property=${encodeURIComponent(propertyId)}`;

  useEffect(() => {
    fetch(scoped('/api/settings')).then(r => r.json()).then(setSettings).catch(() => {});
    fetch('/api/account').then(r => r.json()).then(setAccount).catch(() => {});
    fetch(scoped('/api/expenses?year=all')).then(r => r.json()).then(setExpenses).catch(() => {});
    fetch(scoped(`/api/income-statement?year=${year}`))
      .then(r => r.json()).then(d => setThisYear(d.statement)).catch(() => {});
    fetch(scoped(`/api/income-statement?year=${year - 1}`))
      .then(r => r.json()).then(d => setLastYear(d.statement)).catch(() => {});
    // Opening a property is how one is chosen now that the nav has no switcher,
    // so the rest of the app follows the one being looked at.
    fetch('/api/account', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ activePropertyId: propertyId }),
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  /**
   * Save a field or two, not the whole settings object.
   *
   * The API merges what it is sent over what is stored, so a partial patch
   * cannot erase a field this page never loaded — which is exactly how an
   * annual target used to disappear when some other page saved over it.
   */
  async function patch(p: Partial<Settings>) {
    setSettings(s => (s ? { ...s, ...p } : s));
    await fetch(scoped('/api/settings'), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p),
    });
  }

  async function patchProperty(p: { name?: string; model?: string }) {
    const res = await fetch('/api/account', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: propertyId, ...p }),
    });
    if (res.ok) setAccount(await res.json());
  }

  if (!settings || !account) {
    return <div className="py-12 text-center text-sm text-slate-400">Loading…</div>;
  }

  const property = account.properties.find(p => p.id === propertyId);
  const name = property?.name ?? settings.propertyName;
  const model = property?.model ?? 'str';
  const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency', currency: account.currency ?? 'USD', maximumFractionDigits: 0,
    }).format(n);

  return (
    <div className="max-w-5xl mx-auto">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-700 mb-3"
      >
        <ArrowLeft className="w-3 h-3" /> Dashboard
      </Link>
      <div className="flex flex-wrap items-center gap-2 mb-6">
        <h1 className="text-2xl font-bold text-slate-900">{name}</h1>
        <span className="text-[10px] uppercase tracking-wide text-slate-500 border border-slate-200 rounded px-1.5 py-0.5">
          {model === 'ltr' ? 'Long-term' : 'Short-term'}
        </span>
      </div>

      {/* Where the rest of this unit's books are. Opening this page makes the
          property the one the app is on, so these go straight to its own
          bookings and its own expenses rather than to whichever unit was last
          in view. */}
      <nav className="flex flex-wrap gap-1.5 mb-6">
        {[
          { href: '/bookings', label: 'Bookings' },
          { href: '/expenses', label: 'Expenses' },
          ...(model === 'ltr' ? [{ href: '/leases', label: 'Leases' }] : []),
          { href: '/income-statement', label: 'Income Statement' },
          { href: '/forecast', label: 'Long Term Forecast' },
          { href: '/optimization', label: 'Optimization' },
        ].map(l => (
          <Link
            key={l.href}
            href={l.href}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 bg-white transition-colors"
          >
            {l.label}
          </Link>
        ))}
      </nav>

      {/* Its performance, which is the reason to open a property at all. The
          portfolio is the dashboard now; this is where one unit is read. */}
      <DashboardClient propertyId={propertyId} />

      <h2 className="text-lg font-bold text-slate-900 mt-10 mb-1">Set up {name}</h2>
      <p className="text-slate-500 text-sm mb-4">
        What the app needs to be told about this unit. Everything saves as you leave the field.
      </p>

      <div className="space-y-6">
        <AssetCard settings={settings} model={model} name={name} patch={patch} patchProperty={patchProperty} />
        <FinancingCard settings={settings} patch={patch} fmt={fmt} />
        <RecurringExpensesCard
          expenses={expenses} setExpenses={setExpenses} scoped={scoped} fmt={fmt}
        />
        <HistoryCard settings={settings} patch={patch} year={year} fmt={fmt} />
        <PlanCard
          settings={settings} patch={patch} year={year} fmt={fmt}
          lastYear={lastYear} thisYear={thisYear}
        />
      </div>
    </div>
  );
}

// ── Asset ────────────────────────────────────────────────────────────────────

function AssetCard({ settings, model, name, patch, patchProperty }: {
  settings: Settings;
  model: string;
  name: string;
  patch: (p: Partial<Settings>) => void;
  patchProperty: (p: { name?: string; model?: string }) => void;
}) {
  return (
    <Card
      title="Asset"
      note="What it is and what it cost. The purchase date also fixes the first month the mortgage was owed, so a unit bought in May is not charged for January."
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Name">
          <TextInput value={name} onCommit={v => v && patchProperty({ name: v })} />
        </Field>
        <Field label="How it is let" tip="A label, not a switch. A unit let nightly for half a year and leased for the rest reports both either way.">
          <select
            value={model}
            onChange={e => patchProperty({ model: e.target.value })}
            className={inputClass}
          >
            <option value="str">Short-term — nightly stays</option>
            <option value="ltr">Long-term — leased</option>
          </select>
        </Field>
        <Field label="Address" wide>
          <TextInput value={settings.address} onCommit={v => patch({ address: v })} placeholder="Street, city" />
        </Field>
        <Field label="Purchase price">
          <NumberInput value={settings.purchasePrice} onCommit={v => patch({ purchasePrice: v })} placeholder="0" />
        </Field>
        <Field label="Purchase date" tip="Sets the first month the mortgage is charged against this unit.">
          <TextInput
            type="date" value={settings.purchaseDate}
            onCommit={v => patch({ purchaseDate: v, ownedFrom: v ? v.slice(0, 7) : undefined })}
          />
        </Field>
        <Field label="Current value" tip="What it is worth now. Equity, LTV and the cap rate are read from this.">
          <NumberInput value={settings.propertyValue} onCommit={v => patch({ propertyValue: v })} placeholder="0" />
        </Field>
        <Field label="Sold (month)" tip="Leave empty while you still own it. Set it and the mortgage stops being charged after that month.">
          <TextInput
            type="month" value={settings.ownedUntil}
            onCommit={v => patch({ ownedUntil: v })}
          />
        </Field>
      </div>
    </Card>
  );
}

// ── Financing ────────────────────────────────────────────────────────────────

function FinancingCard({ settings, patch, fmt }: {
  settings: Settings;
  patch: (p: Partial<Settings>) => void;
  fmt: (n: number) => string;
}) {
  const piti = settings.monthlyPITI ?? 0;
  const escrow = (settings.monthlyPropertyTax ?? 0) + (settings.monthlyInsurance ?? 0);
  const pAndI = piti - escrow;

  return (
    <Card
      title="Mortgage"
      note="PITI is the whole payment. Tax and insurance are the part of it that is not the loan — split them out and the statement can report interest, escrow and principal apart, which is what makes NOI and cash flow different numbers."
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Monthly PITI" tip="Principal, interest, taxes and insurance — the whole payment that leaves the bank.">
          <NumberInput value={settings.monthlyPITI} onCommit={v => patch({ monthlyPITI: v ?? 0 })} placeholder="0" />
        </Field>
        <Field label="Interest rate (%)">
          <NumberInput value={settings.mortgageRate} onCommit={v => patch({ mortgageRate: v })} step="0.01" placeholder="0" />
        </Field>
        <Field label="Property tax, monthly" tip="The T in PITI. Inside the payment, not on top of it.">
          <NumberInput value={settings.monthlyPropertyTax} onCommit={v => patch({ monthlyPropertyTax: v })} placeholder="0" />
        </Field>
        <Field label="Insurance, monthly" tip="The second I in PITI. Inside the payment, not on top of it.">
          <NumberInput value={settings.monthlyInsurance} onCommit={v => patch({ monthlyInsurance: v })} placeholder="0" />
        </Field>
        <Field label="Loan balance">
          <NumberInput value={settings.loanBalance} onCommit={v => patch({ loanBalance: v })} placeholder="0" />
        </Field>
        <Field label="Original loan amount">
          <NumberInput value={settings.loanOriginalBalance} onCommit={v => patch({ loanOriginalBalance: v })} placeholder="0" />
        </Field>
        <Field label="Term (years)">
          <NumberInput value={settings.loanTermYears} onCommit={v => patch({ loanTermYears: v })} placeholder="30" />
        </Field>
        <Field label="Structure">
          <select
            value={settings.loanStructure ?? 'fixed'}
            onChange={e => patch({ loanStructure: e.target.value as Settings['loanStructure'] })}
            className={inputClass}
          >
            <option value="fixed">Fixed</option>
            <option value="arm">Adjustable</option>
            <option value="interest_only">Interest only</option>
          </select>
        </Field>
      </div>
      {piti > 0 && (
        <p className="text-xs text-slate-400 mt-4 leading-relaxed">
          {escrow > 0
            ? <>Of {fmt(piti)} a month, {fmt(escrow)} is tax and insurance and {fmt(pAndI)} is principal and interest.{' '}
              {pAndI < 0 && <span className="text-amber-700">Tax and insurance add up to more than the whole payment — one of the three is wrong.</span>}</>
            : <>Tax and insurance are not split out, so the whole {fmt(piti)} is treated as a cost. Principal repayment builds equity rather than being spent, and cash flow cannot tell them apart until these are filled in.</>}
        </p>
      )}
    </Card>
  );
}

// ── Recurring expenses ───────────────────────────────────────────────────────

function RecurringExpensesCard({ expenses, setExpenses, scoped, fmt }: {
  expenses: Expense[];
  setExpenses: (e: Expense[]) => void;
  scoped: (p: string) => string;
  fmt: (n: number) => string;
}) {
  const [adding, setAdding] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('other');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>('monthly');
  const [date, setDate] = useState(`${new Date().toISOString().slice(0, 8)}01`);
  const [busy, setBusy] = useState(false);

  const recurring = expenses.filter(e => e.recurring);
  // What they come to in an average month, which is the figure that belongs
  // next to the rent and the mortgage
  const perMonth = recurring.reduce((s, e) => s + e.amount / everyMonths(e.recurrenceFrequency), 0);

  async function add() {
    const value = parseFloat(amount);
    if (!description.trim() || Number.isNaN(value)) return;
    setBusy(true);
    try {
      const res = await fetch(scoped('/api/expenses'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date, category, description: description.trim(), amount: value,
          recurring: true, recurrenceFrequency: frequency,
        }),
      });
      if (res.ok) {
        setExpenses([...expenses, await res.json()]);
        setDescription(''); setAmount(''); setAdding(false);
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const res = await fetch(scoped(`/api/expenses/${id}`), { method: 'DELETE' });
    if (res.ok) setExpenses(expenses.filter(e => e.id !== id));
  }

  return (
    <Card
      title="Recurring expenses"
      note="Anything that charges on a schedule — a utility, a subscription, a quarterly tax bill. Entered once here and counted in every month it lands in, on the statement and in the forecast alike. One-off costs go on the Expenses page."
    >
      {recurring.length === 0 ? (
        <p className="text-sm text-slate-400">Nothing recurring yet.</p>
      ) : (
        <ul className="divide-y divide-slate-50 -mt-2">
          {recurring.map(e => (
            <li key={e.id} className="flex items-center gap-3 py-2.5">
              <span className="text-sm text-slate-800 min-w-0 truncate flex-1">{e.description}</span>
              <span className="text-[11px] text-slate-400 shrink-0">
                {EXPENSE_CATEGORIES.find(c => c.value === e.category)?.label ?? e.category}
              </span>
              <span className="text-[11px] text-slate-400 shrink-0 w-16 text-right">{frequencyLabel(e)}</span>
              <span className="text-sm font-medium text-slate-700 shrink-0 w-20 text-right">{fmt(e.amount)}</span>
              <button
                onClick={() => remove(e.id)}
                aria-label={`Remove ${e.description}`}
                className="text-slate-300 hover:text-red-500 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {recurring.length > 0 && (
        <p className="text-xs text-slate-400 mt-3">
          {fmt(perMonth)} a month on average, {fmt(perMonth * 12)} a year.
        </p>
      )}

      {adding ? (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 pt-4">
          <Field label="What it is">
            <input
              className={inputClass} value={description} placeholder="Lawn care"
              onChange={e => setDescription(e.target.value)}
            />
          </Field>
          <Field label="Amount each time">
            <input
              type="number" className={inputClass} value={amount} placeholder="0"
              onChange={e => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Category">
            <select className={inputClass} value={category} onChange={e => setCategory(e.target.value as ExpenseCategory)}>
              {EXPENSE_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="How often">
            <select className={inputClass} value={frequency} onChange={e => setFrequency(e.target.value as RecurrenceFrequency)}>
              {RECURRENCE_FREQUENCIES.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </Field>
          <Field label="First charged" tip="It repeats from this month, so a premium first paid in March is charged in March and not in January.">
            <input type="date" className={inputClass} value={date} onChange={e => setDate(e.target.value)} />
          </Field>
          <div className="flex items-end gap-2">
            <button
              onClick={add} disabled={busy}
              className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-lg disabled:opacity-50"
            >
              {busy ? 'Adding…' : 'Add'}
            </button>
            <button onClick={() => setAdding(false)} className="text-sm text-slate-500 px-2 py-2">Cancel</button>
          </div>
        </div>
      ) : (
        <button
          onClick={() => setAdding(true)}
          className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 px-3 py-1.5 rounded-lg"
        >
          <Plus className="w-3 h-3" /> Add a recurring expense
        </button>
      )}
    </Card>
  );
}

// ── History ──────────────────────────────────────────────────────────────────

function HistoryCard({ settings, patch, year, fmt }: {
  settings: Settings;
  patch: (p: Partial<Settings>) => void;
  year: number;
  fmt: (n: number) => string;
}) {
  const years = [year - 1, year - 2, year - 3];
  const [editYear, setEditYear] = useState(year - 1);
  const stored = settings.forecastOverrides?.[String(editYear)];
  const [months, setMonths] = useState<string[]>(
    (stored?.monthlyRevenue ?? Array(12).fill(0)).map(v => (v ? String(v) : '')),
  );
  const [expenses, setExpenses] = useState(stored?.expenses != null ? String(stored.expenses) : '');
  const [piti, setPiti] = useState(stored?.piti != null ? String(stored.piti) : '');
  const [saved, setSaved] = useState(false);

  function pick(y: number) {
    const o = settings.forecastOverrides?.[String(y)];
    setEditYear(y);
    setMonths((o?.monthlyRevenue ?? Array(12).fill(0)).map(v => (v ? String(v) : '')));
    setExpenses(o?.expenses != null ? String(o.expenses) : '');
    setPiti(o?.piti != null ? String(o.piti) : '');
    setSaved(false);
  }

  const values = months.map(v => parseFloat(v.replace(/,/g, '')) || 0);
  const total = values.reduce((s, v) => s + v, 0);

  function save() {
    const overrides = { ...(settings.forecastOverrides ?? {}) };
    const existing = overrides[String(editYear)] ?? {};
    overrides[String(editYear)] = {
      ...existing,
      monthlyRevenue: values,
      // A year the app holds no bookings for is entered by hand end to end, so
      // the annual figure is the sum of the months rather than a separate
      // number that can disagree with them.
      revenue: total > 0 ? total : undefined,
      expenses: expenses.trim() === '' ? undefined : parseFloat(expenses) || 0,
      piti: piti.trim() === '' ? undefined : parseFloat(piti) || 0,
      isManualYear: total > 0 ? true : existing.isManualYear,
    };
    patch({ forecastOverrides: overrides });
    setSaved(true);
  }

  return (
    <Card
      title="Historical data"
      note="Years from before the app was keeping the books. The monthly figures are what the plan is shaped by — a goal spread evenly calls every January ahead and every July behind — and they are what the long-term forecast grows from."
    >
      <div className="flex flex-wrap items-center gap-1.5 mb-4">
        {years.map(y => (
          <button
            key={y}
            onClick={() => pick(y)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              editYear === y ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            {y}
            {settings.forecastOverrides?.[String(y)]?.monthlyRevenue?.some(v => v > 0) && (
              <span className="ml-1.5 text-[10px] opacity-60">entered</span>
            )}
          </button>
        ))}
      </div>

      <p className="text-xs text-slate-500 mb-2">Gross revenue by month, {editYear}</p>
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {MONTHS.map((m, i) => (
          <div key={m}>
            <label className="text-[10px] text-slate-400 block mb-0.5">{m}</label>
            <input
              type="text" inputMode="decimal" value={months[i]} placeholder="0"
              onChange={e => {
                const next = [...months];
                next[i] = e.target.value;
                setMonths(next);
                setSaved(false);
              }}
              className="w-full text-sm border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-emerald-400"
            />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
        <Field label={`Operating expenses, ${editYear}`} tip="The whole year, excluding the mortgage.">
          <input
            type="number" className={inputClass} value={expenses} placeholder="0"
            onChange={e => { setExpenses(e.target.value); setSaved(false); }}
          />
        </Field>
        <Field label={`Mortgage paid, ${editYear}`} tip="The whole year's PITI. Leave empty to use the monthly payment above times the months owned.">
          <input
            type="number" className={inputClass} value={piti} placeholder="0"
            onChange={e => { setPiti(e.target.value); setSaved(false); }}
          />
        </Field>
        <div className="flex items-end">
          <div className="text-sm">
            <p className="text-xs text-slate-400">Year total</p>
            <p className="font-bold text-slate-900">{fmt(total)}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3 mt-4">
        <button
          onClick={save}
          className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          Save {editYear}
        </button>
        {saved && <span className="text-xs text-emerald-600">Saved.</span>}
      </div>
    </Card>
  );
}

// ── Plan ─────────────────────────────────────────────────────────────────────

function PlanCard({ settings, patch, year, fmt, lastYear, thisYear }: {
  settings: Settings;
  patch: (p: Partial<Settings>) => void;
  year: number;
  fmt: (n: number) => string;
  lastYear: AnnualStatement | null;
  thisYear: AnnualStatement | null;
}) {
  const [planYear, setPlanYear] = useState(year);
  const stored: PropertyPlan = settings.plans?.[String(planYear)] ?? {};
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(PLAN_LAYERS.map(l => [l.key, stored[l.key] != null ? String(stored[l.key]) : ''])),
  );
  const [occ, setOcc] = useState(settings.targetOccupancyPct != null ? String(settings.targetOccupancyPct) : '');
  const [adr, setAdr] = useState(settings.targetAdr != null ? String(settings.targetAdr) : '');
  const [saved, setSaved] = useState(false);

  function pickYear(y: number) {
    const p = settings.plans?.[String(y)] ?? {};
    setPlanYear(y);
    setDraft(Object.fromEntries(PLAN_LAYERS.map(l => [l.key, p[l.key] != null ? String(p[l.key]) : ''])));
    setSaved(false);
  }

  const growthPct = settings.forecastGrowthByYear?.[String(planYear)] ?? settings.forecastGrowthPct ?? 0;

  // Last finished year first. A unit with no history — one let on a lease
  // signed for next year — is planned from what it is contracted to do this
  // year instead, which beats growth applied to zero.
  const historic = basisOf(lastYear);
  const contracted = basisOf(thisYear);
  const useHistory = historic != null && historic.grossRevenue > 0;
  const basis = useHistory ? historic : (contracted && contracted.grossRevenue > 0 ? contracted : null);
  const basisLabel = useHistory ? `${year - 1} actuals, grown ${growthPct}%` : `what ${year} is contracted to do`;

  function propose() {
    if (!basis) return;
    const p = proposePlan(basis, useHistory ? growthPct : 0);
    setDraft(Object.fromEntries(PLAN_LAYERS.map(l => [l.key, p[l.key] != null ? String(p[l.key]) : ''])));
    setSaved(false);
  }

  function save() {
    const plan: PropertyPlan = {};
    for (const l of PLAN_LAYERS) {
      const raw = (draft[l.key] ?? '').trim();
      if (raw === '') continue;
      const n = parseFloat(raw.replace(/,/g, ''));
      if (!Number.isNaN(n)) plan[l.key] = n;
    }
    const plans = { ...(settings.plans ?? {}), [String(planYear)]: plan };
    patch({
      plans,
      targetOccupancyPct: occ.trim() === '' ? undefined : parseFloat(occ) || 0,
      targetAdr: adr.trim() === '' ? undefined : parseFloat(adr) || 0,
    });
    setSaved(true);
  }

  return (
    <Card
      title="Plan"
      note="What this unit is held to, layer by layer. A layer left empty is derived from the gross goal at the margins the property ran at last year — which is all there used to be, and which gives a unit with no finished year behind it no plan at all."
    >
      <div className="flex flex-wrap items-center gap-1.5 mb-4">
        {[year, year + 1].map(y => (
          <button
            key={y}
            onClick={() => pickYear(y)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              planYear === y ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            {y}
          </button>
        ))}
        {basis && (
          <button
            onClick={propose}
            className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium border border-slate-200 text-slate-600 hover:border-emerald-300 hover:text-emerald-700 px-3 py-1.5 rounded-lg"
          >
            <Wand2 className="w-3 h-3" /> Propose from {basisLabel}
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {PLAN_LAYERS.map(l => (
          <Field key={l.key} label={l.label} tip={l.tip}>
            <input
              type="text" inputMode="decimal" className={inputClass}
              value={draft[l.key] ?? ''} placeholder="derived"
              onChange={e => { setDraft({ ...draft, [l.key]: e.target.value }); setSaved(false); }}
            />
          </Field>
        ))}
        <Field label="Occupancy goal (%)">
          <input
            type="number" className={inputClass} value={occ} placeholder="0"
            onChange={e => { setOcc(e.target.value); setSaved(false); }}
          />
        </Field>
        <Field label="ADR goal" tip="Average nightly rate. A unit let on a lease sells no nights, so it has none.">
          <input
            type="number" className={inputClass} value={adr} placeholder="0"
            onChange={e => { setAdr(e.target.value); setSaved(false); }}
          />
        </Field>
      </div>

      {basis && (
        <p className="text-xs text-slate-400 mt-4">
          For reference, {useHistory ? year - 1 : year} ran {fmt(basis.grossRevenue)} gross,{' '}
          {fmt(basis.operatingIncome)} NOI and {fmt(basis.netIncome)} cash flow.
        </p>
      )}

      <div className="flex items-center gap-3 mt-4">
        <button
          onClick={save}
          className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium px-4 py-2 rounded-lg"
        >
          Save the {planYear} plan
        </button>
        {saved && <span className="text-xs text-emerald-600">Saved.</span>}
      </div>
    </Card>
  );
}
