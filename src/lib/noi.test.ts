import { describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildAnnualStatement } from '@/lib/statement';
import { DEFAULT_PROPERTY_ID } from '@/lib/storage';
import type { Booking } from '@/types';

/**
 * Where property tax and insurance belong.
 *
 * They are operating costs wherever they are paid from, and they are usually
 * paid inside the mortgage payment — which is how they ended up below NOI
 * along with the loan, leaving an NOI struck before two of the largest costs
 * of owning the place. These pin the move above the line, and pin cash flow
 * to exactly where it was: the payment is the payment, however it is split.
 */

const booking = (id: string, checkIn: string, income: number): Booking => ({
  id, sourceId: 'manual', platform: 'direct', uid: id, summary: id,
  checkIn, checkOut: '', nights: 3, income, createdAt: '', updatedAt: '',
} as Booking);

/** A year of stays, one a month, so every month carries the payment. */
const YEAR = Array.from({ length: 12 }, (_, i) =>
  booking(`b${i}`, `2026-${String(i + 1).padStart(2, '0')}-10`, 5000));

async function seed(userId: string, settings: Record<string, unknown>) {
  const dir = path.join(process.env.STR_DATA_DIR!, userId, 'properties', DEFAULT_PROPERTY_ID);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'bookings.json'), JSON.stringify(YEAR, null, 2));
  await writeFile(path.join(dir, 'settings.json'), JSON.stringify(settings, null, 2));
}

const scopeFor = (userId: string) => ({ userId, propertyId: DEFAULT_PROPERTY_ID });

/** A payment that can be split three ways: $400 of it is escrow. */
const SPLIT = {
  monthlyPITI: 2000,
  monthlyPropertyTax: 300,
  monthlyInsurance: 100,
  loanBalance: 200_000,
  mortgageRate: 6,
  loanTermYears: 30,
  loanOriginalBalance: 220_000,
};

describe('NOI with tax and insurance entered', () => {
  it('counts them as operating costs', async () => {
    await seed('noi-split', SPLIT);
    const { statement: withEscrow } = await buildAnnualStatement(scopeFor('noi-split'), 2026);
    await seed('noi-none', { monthlyPITI: 2000 });
    const { statement: without } = await buildAnnualStatement(scopeFor('noi-none'), 2026);

    // $400 a month of the payment is tax and insurance, so NOI is $4,800 lower
    expect(without.operatingIncome - withEscrow.operatingIncome).toBe(4_800);
    expect(withEscrow.escrow).toBe(4_800);
  });

  it('leaves cash flow exactly where it was', async () => {
    await seed('noi-cf-split', SPLIT);
    const { statement: a } = await buildAnnualStatement(scopeFor('noi-cf-split'), 2026);
    await seed('noi-cf-none', { monthlyPITI: 2000 });
    const { statement: b } = await buildAnnualStatement(scopeFor('noi-cf-none'), 2026);

    // The payment is the payment: 60,000 of revenue less 24,000 of it
    expect(a.netIncome).toBe(b.netIncome);
    expect(a.netIncome).toBe(60_000 - 24_000);
  });

  it('adds the principal back to reach net income, and nothing else', async () => {
    await seed('noi-profit', SPLIT);
    const { statement } = await buildAnnualStatement(scopeFor('noi-profit'), 2026);
    expect(statement.netProfit - statement.netIncome).toBeCloseTo(statement.mortgagePrincipal, 6);
  });

  it('keeps the three parts of the payment summing to it', async () => {
    await seed('noi-parts', SPLIT);
    const { statement } = await buildAnnualStatement(scopeFor('noi-parts'), 2026);
    const parts = statement.mortgageInterest + statement.mortgagePrincipal + statement.mortgageTaxesInsurance;
    expect(parts).toBeCloseTo(statement.piti, 6);
  });

  it('charges NOI only with the escrow that was named', async () => {
    // What the loan does not explain is larger than the tax and insurance
    // entered — a payment can carry PMI, HOA or a shortfall nobody has
    // itemised. Only the named part is an operating cost; the remainder
    // stays below NOI with the loan it came from.
    await seed('noi-remainder', SPLIT);
    const { statement } = await buildAnnualStatement(scopeFor('noi-remainder'), 2026);
    expect(statement.escrow).toBe(4_800);
    expect(statement.mortgageTaxesInsurance).toBeGreaterThan(statement.escrow);
    expect(statement.netIncome).toBe(60_000 - 24_000);
  });
});

describe('NOI with a payment that cannot be split', () => {
  it('charges nothing to NOI rather than the whole mortgage', async () => {
    await seed('noi-flat', { monthlyPITI: 2000 });
    const { statement } = await buildAnnualStatement(scopeFor('noi-flat'), 2026);
    // Revenue less nothing: no expenses, and no escrow anybody has named
    expect(statement.escrow).toBe(0);
    expect(statement.operatingIncome).toBe(60_000);
    expect(statement.netIncome).toBe(60_000 - 24_000);
  });

  it('reports net income as cash flow, there being no principal to add back', async () => {
    await seed('noi-flat-2', { monthlyPITI: 2000 });
    const { statement } = await buildAnnualStatement(scopeFor('noi-flat-2'), 2026);
    expect(statement.mortgagePrincipal).toBe(0);
    expect(statement.netProfit).toBe(statement.netIncome);
  });

  it('takes tax and insurance even without the loan detail to split the rest', async () => {
    // Tax and insurance are known; the balance and rate are not. NOI can
    // still be struck properly — only interest and principal stay merged.
    await seed('noi-escrow-only', {
      monthlyPITI: 2000, monthlyPropertyTax: 300, monthlyInsurance: 100,
    });
    const { statement } = await buildAnnualStatement(scopeFor('noi-escrow-only'), 2026);
    expect(statement.escrow).toBe(4_800);
    expect(statement.operatingIncome).toBe(60_000 - 4_800);
    expect(statement.netIncome).toBe(60_000 - 24_000);
  });
});
