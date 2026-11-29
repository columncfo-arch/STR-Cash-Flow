// What cleaning cost a period.
//
// There are two ways to know: a rate per turnover set once in Settings, and the
// receipts themselves. The rate is a convenience for an owner who has not
// entered anything; a receipt is what was actually paid. They were being added
// together, so a month with both counted its cleaning twice — plausibly, since
// the category total still looked like a cleaning bill.
//
// A receipt wins. Entering one for a month is how an owner corrects the rule
// for that month, which also means the correction is visible: the figure in the
// expense list is the figure in the statement.

/** What this needs of a stay to know whether anyone cleaned up after it. */
export interface CleanableStay {
  income: number;
}

/** What this needs of a logged expense. */
export interface CleaningEntry {
  amount: number;
}

/**
 * Turnovers worth charging for.
 *
 * A zero-income row stands in for a cancellation, and nobody cleaned a room
 * that was never occupied. The rest of the app already excludes these from
 * nights, occupancy, ADR and booking counts; charging them a turnover was the
 * one place that did not.
 */
export function billableTurnovers(stays: readonly CleanableStay[]): number {
  return stays.filter(s => s.income > 0).length;
}

/**
 * The cleaning figure for a period.
 *
 * Receipts if there are any, otherwise the rate applied to the turnovers that
 * happened. Never both. Presence of an entry decides it rather than its total,
 * so a month whose receipts net to zero — a charge and its credit — still reads
 * as entered rather than falling back to the rule.
 */
export function cleaningExpense(
  manualEntries: readonly CleaningEntry[],
  perTurnover: number,
  stays: readonly CleanableStay[],
): number {
  if (manualEntries.length > 0) {
    return manualEntries.reduce((t, e) => t + e.amount, 0);
  }
  if (perTurnover <= 0) return 0;
  return perTurnover * billableTurnovers(stays);
}
