'use client';
import {
  ComposedChart, Bar, Line, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine,
  ReferenceDot,
} from 'recharts';
import { pacingStatus } from '@/lib/pacing';

/**
 * A lease date, plotted against the month it falls in.
 *
 * Amber is a deadline to give or receive notice and can still be acted on; red
 * is a tenancy ending and a unit standing empty unless it is re-let. A unit let
 * nightly has no leases, so it has no dots — the conditional rendering falls
 * out of the data rather than needing a rule about models.
 */
export type ChartMilestone = {
  /** The month's own label, which is what the category axis is keyed on. */
  month: string;
  kind: 'notice' | 'end';
  label: string;
};

/** A month, and what it was held to. */
export type MonthDatum = {
  name: string;
  /** What the month actually did. */
  actual: number;
  /** What it was supposed to do, or null where nothing was planned for it. */
  target: number | null;
  isCurrent: boolean;
  /** A month still ahead: `actual` is what is booked, not what was earned. */
  isForecast?: boolean;
  /** Where the month's figure came from, keyed by series id. Only for a
   *  portfolio, where the bar is a stack of properties. */
  parts?: Record<string, number>;
  /**
   * The same month a year earlier, where there is one.
   *
   * Drawn as a second line so the comparison is visible month by month and
   * not only as one percentage above the chart: a window can be up on the
   * year while the month in progress is well down on its counterpart.
   */
  prior?: number | null;
};

/**
 * One property's slice of the stack.
 *
 * Colour follows the property, not its position in the stack, so hiding one
 * never repaints the others.
 */
export type ChartSeries = { key: string; label: string; color: string };

/**
 * Is this month behind its plan by enough to say so?
 *
 * The same band the status tiles are read against, so a bar and the tile above
 * it cannot call the same month different things.
 */
function missedPlan(d: MonthDatum): boolean {
  if (d.target == null || d.target === 0) return false;
  const variancePct = ((d.actual - d.target) / Math.abs(d.target)) * 100;
  return pacingStatus(variancePct).label === 'Behind';
}

/** Money ticks: whole dollars while small, thousands above, sign in front. */
const moneyTick = (v: number) => {
  const abs = Math.abs(v);
  const s = abs >= 1000 ? `$${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k` : `$${Math.round(abs)}`;
  return v < 0 ? `−${s}` : s;
};

function MonthTooltip({
  active, payload, fmt, actualLabel, pendingNote, series,
}: {
  active?: boolean;
  payload?: { payload: MonthDatum }[];
  fmt: (n: number) => string;
  actualLabel: string;
  pendingNote: string;
  series?: ChartSeries[];
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  const gap = d.target == null ? null : d.actual - d.target;

  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-sm min-w-[200px]">
      {/* "Booked", not "so far": these months carry everything sold for them,
          including stays that have not happened yet. */}
      <p className="font-semibold text-slate-800 mb-2">{d.name}{d.isForecast ? ' · booked' : ''}</p>
      {/* Named, not colour alone: the stack's hues are below 3:1 on white and
          carry identity, so the figure that belongs to each one is written out */}
      {series?.map(s => (
        <div key={s.key} className="flex justify-between gap-6">
          <span className="text-slate-500 flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: s.color }} />
            <span className="truncate">{s.label}</span>
          </span>
          <span className="font-medium">{fmt(d.parts?.[s.key] ?? 0)}</span>
        </div>
      ))}
      <div className={`flex justify-between gap-6 ${series?.length ? 'border-t border-slate-100 mt-2 pt-2' : ''}`}>
        <span className="text-slate-500">{actualLabel}</span>
        <span className="font-semibold">{fmt(d.actual)}</span>
      </div>
      {d.prior != null && (
        <div className="flex justify-between gap-6">
          <span className="text-slate-500">Last year</span>
          <span className="font-medium text-slate-600">{fmt(d.prior)}</span>
        </div>
      )}
      {d.target == null ? (
        <p className="text-slate-400 text-xs mt-2 pt-2 border-t border-slate-100">{pendingNote}</p>
      ) : (
        <>
          <div className="flex justify-between gap-6">
            <span className="text-slate-500">Plan</span>
            <span className="font-medium text-slate-600">{fmt(d.target)}</span>
          </div>
          <div className="flex justify-between gap-6 border-t border-slate-100 mt-2 pt-2">
            <span className="text-slate-500">{gap! >= 0 ? 'Over plan' : 'Under plan'}</span>
            <span className={`font-semibold ${gap! >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
              {gap! >= 0 ? '+' : '−'}{fmt(Math.abs(gap!))}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * A year, month by month, at the level each month actually reached.
 *
 * This used to plot the *gap* to plan — bars above and below a zero line that
 * was the target, with the level itself behind them as a faint line on a second
 * axis of its own. It was unreadable. A month that earned more than the one
 * before it could draw a deeper red bar, two axes meant two different zeros,
 * and a tenancy paying more rent than the last one looked like a loss. The
 * question people actually ask of a year chart is how much each month made.
 *
 * So the bar is the month's own figure and the plan runs across it as a line.
 * The comparison is still there — a bar under the line missed, one over it beat
 * — and it reads without a legend. Colour carries the same meaning it did:
 * green at or above plan, red below, grey for months nobody has lived yet,
 * whose bars are what is on the books rather than what was earned.
 */
export function YearMonthChart({
  data, fmt, selectedIndex, onSelect, actualLabel = 'Earned', pendingNote = 'No plan for this month',
  milestones = [], series,
}: {
  data: MonthDatum[];
  fmt: (n: number) => string;
  /** Dims the other months, for the month drill-down. */
  selectedIndex: number | null;
  onSelect: (data: unknown) => void;
  actualLabel?: string;
  pendingNote?: string;
  /** Lease dates to mark on the months they fall in. */
  milestones?: ChartMilestone[];
  /**
   * Split each month's bar by property. Without it the bar is one block
   * coloured by whether the month met its plan, which is what a single
   * property wants; with it, colour is identity and the plan line alone
   * carries the comparison.
   */
  series?: ChartSeries[];
}) {
  // Cash flow runs below zero, and a zero line only earns its ink when
  // something crosses it
  const hasNegative = data.some(d => d.actual < 0 || (d.target ?? 0) < 0 || (d.prior ?? 0) < 0);
  /** Only drawn where a year earlier was actually supplied. */
  const hasPrior = data.some(d => d.prior != null);

  return (
    <ResponsiveContainer width="100%" height={300}>
      <ComposedChart data={data} onClick={onSelect} style={{ cursor: 'pointer' }} barCategoryGap="25%">
        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
        <XAxis dataKey="name" tick={(props) => {
          const { x, y, payload, index } = props;
          const isSelected = index === selectedIndex;
          return (
            <g transform={`translate(${x},${y})`}>
              <text
                x={0} y={0} dy={16}
                textAnchor="middle"
                fontSize={12}
                fontWeight={isSelected ? 700 : 400}
                fill={isSelected ? '#0f172a' : '#94a3b8'}
              >
                {payload.value}
              </text>
              {isSelected && (
                <line x1={-20} y1={4} x2={20} y2={4} stroke="#0f172a" strokeWidth={2} />
              )}
            </g>
          );
        }} />
        <YAxis tick={{ fontSize: 12 }} tickFormatter={moneyTick} width={60} />
        <Tooltip
          cursor={{ fill: '#0f172a0a' }}
          content={(props) => (
            <MonthTooltip
              active={props.active}
              payload={props.payload as unknown as { payload: MonthDatum }[]}
              fmt={fmt}
              actualLabel={actualLabel}
              pendingNote={pendingNote}
              series={series}
            />
          )}
        />
        {hasNegative && <ReferenceLine y={0} stroke="#475569" strokeWidth={1.5} />}
        {series?.map(s => (
          <Bar
            key={s.key} stackId="month" isAnimationActive={false}
            dataKey={(d: MonthDatum) => d.parts?.[s.key] ?? 0}
            fill={s.color}
            // A hairline of the surface between segments, so two fills that
            // touch are still two fills
            stroke="#fff" strokeWidth={1.5}
          >
            {/* Months still ahead are held back, as the grey bar does on a
                single property: that is what is booked, not what was earned */}
            {data.map((d, i) => (
              <Cell key={i} opacity={d.isForecast ? 0.4 : 1} />
            ))}
          </Bar>
        ))}
        {!series && (
        <Bar dataKey="actual" isAnimationActive={false} radius={[4, 4, 0, 0]}>
          {data.map((d, i) => (
            <Cell
              key={i}
              // Grey for months still ahead: a bar under the line there is
              // revenue left to sell, not revenue missed.
              //
              // Red is for missing the plan, not for being a hair under it.
              // The same 5% band the status tiles use decides, so a month
              // $20 short of $3,000 is not painted the same colour as one
              // that earned nothing.
              fill={d.isForecast ? '#e2e8f0'
                : d.target == null ? '#94a3b8'
                : missedPlan(d) ? '#f43f5e' : '#10b981'}
              opacity={selectedIndex === null || selectedIndex === i ? 1 : 0.25}
            />
          ))}
        </Bar>
        )}
        {/* Over the bars, because it is the thing they are measured against.
            Animation off, as on the month charts: the period toggle and the
            month drill-down swap these in and out, and redrawing on every
            click is noise. */}
        {/* Last year, where it is being compared. Thinner and lighter than
            the plan: the plan is what the months are judged against and has
            to stay the line the eye goes to, while this is context. */}
        {hasPrior && (
          <Line
            dataKey="prior" type="monotone"
            stroke="#94a3b8" strokeWidth={1.5} dot={false} connectNulls
            isAnimationActive={false}
          />
        )}
        <Line
          dataKey="target" type="monotone"
          stroke="#475569" strokeWidth={2} strokeDasharray="4 3" dot={false} connectNulls={false}
          isAnimationActive={false}
        />
        {/* Hung off the zero line: a dot on a bar would move with the bar.
            Small and unlabelled — what each one is belongs to the line beneath
            the chart, which has room for a date and a name. */}
        {milestones.map(m => (
          <ReferenceDot
            key={`${m.month}-${m.kind}-${m.label}`}
            x={m.month} y={0} r={4}
            fill={m.kind === 'notice' ? '#f59e0b' : '#ef4444'}
            stroke="#fff" strokeWidth={1.5}
          />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
