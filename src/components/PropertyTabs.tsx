'use client';

/**
 * Which unit a page is reporting on.
 *
 * Several pages hold one property's assumptions — the loan, what the place is
 * worth, what was put into it — and each used to work on whichever unit the
 * rest of the app happened to be set to. That made the same figure land in
 * different places depending on the route taken to it, and a page could show
 * one unit's rows beside another's assumptions. A page that reads or writes a
 * property's settings carries this, so the unit is always named on screen and
 * always travels with the request.
 */
export interface PropertyOption {
  id: string;
  name: string;
}

export default function PropertyTabs({
  properties, value, onChange, includeAll = false,
}: {
  properties: PropertyOption[];
  value: string;
  onChange: (id: string) => void;
  /** Adds an "All properties" tab, for pages that can add units together. */
  includeAll?: boolean;
}) {
  // One unit is not a choice, and a row of one button only takes up room
  if (properties.length < 2) return null;
  const options = [
    ...properties.map(p => ({ id: p.id, label: p.name || 'Property' })),
    ...(includeAll ? [{ id: 'all', label: 'All properties' }] : []),
  ];
  return (
    <div className="flex items-center gap-1.5">
      {options.map(opt => (
        <button
          key={opt.id}
          onClick={() => onChange(opt.id)}
          aria-pressed={value === opt.id}
          className={`px-3 py-2 rounded-lg text-sm font-medium transition-colors max-w-[11rem] truncate ${
            value === opt.id
              ? 'bg-slate-900 text-white'
              : 'border border-slate-200 text-slate-600 hover:border-slate-300 bg-white'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
