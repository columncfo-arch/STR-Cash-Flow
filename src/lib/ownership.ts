// When a property was yours to pay for.
//
// The mortgage was charged to every month of every year, because nothing
// recorded when ownership began. For a unit bought part-way through a year
// that invents months of PITI it never cost — and the invention lands on cash
// flow, which is the figure the whole page is read for. A long-let taking
// $3,000 of rent against $2,099 of mortgage should show $901 a month; charged
// five months it did not owe, it showed a loss instead.
//
// Absent bounds mean "always", so a property that says nothing behaves exactly
// as it did before.

/** What this needs of a property's settings. */
export interface OwnedSpan {
  /** `YYYY-MM`, the first month the mortgage was owed. */
  ownedFrom?: string;
  /** `YYYY-MM`, the last. Set when a property has been sold. */
  ownedUntil?: string;
}

/** Whether a `YYYY-MM` falls inside the span. */
export function ownsMonth(span: OwnedSpan, month: string): boolean {
  if (span.ownedFrom && month < span.ownedFrom) return false;
  if (span.ownedUntil && month > span.ownedUntil) return false;
  return true;
}

/** How many months of a year the property was owned for. */
export function ownedMonthsIn(span: OwnedSpan, year: number): number {
  let n = 0;
  for (let m = 1; m <= 12; m++) {
    if (ownsMonth(span, `${year}-${String(m).padStart(2, '0')}`)) n++;
  }
  return n;
}

/**
 * The months of a year to charge the mortgage against.
 *
 * `through` caps a year still running at the months that have happened, which
 * is what the annual figure already did — a year in progress should not carry
 * payments not yet made. Ownership narrows it further.
 */
export function pitiMonthsIn(span: OwnedSpan, year: number, through: number): number {
  let n = 0;
  for (let m = 1; m <= through; m++) {
    if (ownsMonth(span, `${year}-${String(m).padStart(2, '0')}`)) n++;
  }
  return n;
}
