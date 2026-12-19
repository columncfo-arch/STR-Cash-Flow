import { describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildAnnualStatement } from '@/lib/statement';
import { DEFAULT_PROPERTY_ID } from '@/lib/storage';
import type { Expense } from '@/types';

/**
 * Does a recurring cost reach every month it is charged in?
 *
 * Reported as "I added a recurring expense of $557 for five years and it was
 * only added to April 2026". The question has two layers: whether the series
 * expands at all, and whether each surface that totals a period asks it to.
 * These pin the statement layer so what is left is the other one.
 */

const expense = (over: Partial<Expense> = {}): Expense => ({
  id: 'e1',
  date: '2026-04-15',
  category: 'maintenance',
  description: 'Loan servicing',
  amount: 557,
  recurring: true,
  recurrenceFrequency: 'monthly',
  recurrenceEnd: '2031-04-15',
  createdAt: '', updatedAt: '',
  ...over,
});

async function seed(userId: string, expenses: Expense[]) {
  const dir = path.join(process.env.STR_DATA_DIR!, userId, 'properties', DEFAULT_PROPERTY_ID);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'expenses.json'), JSON.stringify(expenses, null, 2));
  await writeFile(path.join(dir, 'settings.json'), JSON.stringify({ monthlyPITI: 0 }, null, 2));
}

const scopeFor = (userId: string) => ({ userId, propertyId: DEFAULT_PROPERTY_ID });

describe('a monthly cost that runs for five years', () => {
  it('is charged in every month from the one it starts in', async () => {
    const userId = 'rec-every-month';
    await seed(userId, [expense()]);
    const { statement } = await buildAnnualStatement(scopeFor(userId), 2026);

    // April is month 4; it starts there and runs to the end of the year
    for (const m of [4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      expect(statement.months[m - 1].expensesByCategory.maintenance).toBe(557);
    }
    for (const m of [1, 2, 3]) {
      expect(statement.months[m - 1].expensesByCategory.maintenance).toBe(0);
    }
  });

  it('carries on into the years after the one it began in', async () => {
    const userId = 'rec-next-year';
    await seed(userId, [expense()]);
    const { statement } = await buildAnnualStatement(scopeFor(userId), 2028);
    expect(statement.totalOperatingExpenses).toBe(557 * 12);
  });

  it('stops after the end date rather than running forever', async () => {
    const userId = 'rec-ends';
    await seed(userId, [expense()]);
    const { statement } = await buildAnnualStatement(scopeFor(userId), 2031);
    // Charged January to April, then done
    expect(statement.totalOperatingExpenses).toBe(557 * 4);
    const { statement: after } = await buildAnnualStatement(scopeFor(userId), 2032);
    expect(after.totalOperatingExpenses).toBe(0);
  });

  it('takes the whole series out of cash flow, not one month of it', async () => {
    const userId = 'rec-cash-flow';
    await seed(userId, []);
    const { statement: before } = await buildAnnualStatement(scopeFor(userId), 2027);
    await seed(userId, [expense()]);
    const { statement: after } = await buildAnnualStatement(scopeFor(userId), 2027);
    expect(before.netIncome - after.netIncome).toBe(557 * 12);
  });

  it('leaves cash flow alone when the cost is capital', async () => {
    // Capital spend is outside NOI by design. It is also outside cash flow,
    // which is why a roof entered under Capital Expenditure moves neither.
    const userId = 'rec-capex';
    await seed(userId, [expense({ category: 'capex' })]);
    const { statement } = await buildAnnualStatement(scopeFor(userId), 2027);
    expect(statement.capitalExpenses).toBe(557 * 12);
    expect(statement.totalOperatingExpenses).toBe(0);
    expect(statement.netIncome).toBe(0);
  });

  it('counts once a year when that is the cadence asked for', async () => {
    const userId = 'rec-annual';
    await seed(userId, [expense({ recurrenceFrequency: 'annual' })]);
    const { statement } = await buildAnnualStatement(scopeFor(userId), 2027);
    expect(statement.totalOperatingExpenses).toBe(557);
    expect(statement.months[3].expensesByCategory.maintenance).toBe(557);
  });
});
