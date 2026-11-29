import { describe, expect, it } from 'vitest';
import { billableTurnovers, cleaningExpense } from '@/lib/cleaning';

const stay = (income: number) => ({ income });
const receipt = (amount: number) => ({ amount });

/** Four stays, one of them a cancellation. */
const STAYS = [stay(1200), stay(0), stay(800), stay(950)];

describe('turnovers worth charging for', () => {
  /**
   * Nobody cleaned a room that was never occupied. Everywhere else a
   * zero-income row is treated as a cancellation and left out of nights,
   * occupancy, ADR and booking counts; the cleaning rule was the one place
   * still billing it.
   */
  it('leaves out a cancellation', () => expect(billableTurnovers(STAYS)).toBe(3));

  it('counts every stay that earned something', () =>
    expect(billableTurnovers([stay(100), stay(200)])).toBe(2));

  it('counts none on an empty month', () => expect(billableTurnovers([])).toBe(0));

  it('counts none in a month of nothing but cancellations', () =>
    expect(billableTurnovers([stay(0), stay(0)])).toBe(0));
});

describe('the rate, where nothing was entered', () => {
  it('charges each real turnover', () =>
    expect(cleaningExpense([], 110, STAYS)).toBe(330));

  it('does not charge the cancellation', () =>
    expect(cleaningExpense([], 110, STAYS)).toBeLessThan(110 * STAYS.length));

  it('charges nothing on a month with no stays', () =>
    expect(cleaningExpense([], 110, [])).toBe(0));

  it('charges nothing where no rate is set', () =>
    expect(cleaningExpense([], 0, STAYS)).toBe(0));

  it('ignores a negative rate rather than crediting the month', () =>
    expect(cleaningExpense([], -50, STAYS)).toBe(0));
});

/**
 * The double count. Receipts were summed into the cleaning category and the
 * rate was then added on top, so a month with both billed its cleaning twice —
 * and the total still looked like a plausible cleaning bill.
 */
describe('receipts, which beat the rate', () => {
  it('uses what was entered', () =>
    expect(cleaningExpense([receipt(95), receipt(120)], 110, STAYS)).toBe(215));

  it('does not add the rate on top', () => {
    const entered = cleaningExpense([receipt(95), receipt(120)], 110, STAYS);
    expect(entered).toBe(215);
    expect(entered).not.toBe(215 + 330);
  });

  it('uses a single receipt as the whole figure', () =>
    expect(cleaningExpense([receipt(400)], 110, STAYS)).toBe(400));

  // A month corrected to nothing is still a month that was corrected
  it('takes a receipt of zero as entered rather than falling back', () =>
    expect(cleaningExpense([receipt(0)], 110, STAYS)).toBe(0));

  it('nets a charge against its credit', () =>
    expect(cleaningExpense([receipt(330), receipt(-330)], 110, STAYS)).toBe(0));

  it('falls back to the rate once the entries are gone', () =>
    expect(cleaningExpense([], 110, STAYS)).toBe(330));
});

describe('the two never combine', () => {
  it('is always one source or the other', () => {
    const rate = cleaningExpense([], 110, STAYS);
    const entered = cleaningExpense([receipt(250)], 110, STAYS);
    expect(rate).toBe(330);
    expect(entered).toBe(250);
    expect(entered + rate).not.toBe(cleaningExpense([receipt(250)], 110, STAYS));
  });
});
