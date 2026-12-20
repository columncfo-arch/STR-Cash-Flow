import { describe, expect, it } from 'vitest';
import { balanceAfterMonths, monthlyPrincipalAndInterest, splitPiti } from '@/lib/mortgage';
import type { LoanStructure, Settings } from '@/types';

const settings = (over: Partial<Settings> = {}) => ({ monthlyPITI: 3750, ...over }) as Settings;

const loan = settings({
  loanBalance: 320_000, mortgageRate: 6.75, loanTermYears: 27, loanStructure: 'fixed',
});

describe('splitting a mortgage payment into what it costs and what it buys', () => {
  const pAndI = monthlyPrincipalAndInterest(loan)!;
  const split = splitPiti(loan);

  it('computes a sane monthly principal and interest', () => {
    expect(pAndI).toBeGreaterThan(2000);
    expect(pAndI).toBeLessThan(2400);
  });

  // The guarantee the whole split rests on: the dashboard subtracts interest
  // and escrow as costs and treats principal as equity, so three parts that do
  // not add back to the payment would quietly invent or lose money
  it('always sums back to the payment', () =>
    expect(split.interest + split.principal + split.taxesInsurance).toBeCloseTo(3750, 6));

  it('takes interest as balance × monthly rate', () =>
    expect(split.interest).toBeCloseTo(320_000 * 0.0675 / 12, 2));

  it('takes principal as the rest of the loan payment', () =>
    expect(split.principal).toBeCloseTo(pAndI - split.interest, 2));

  it('says the split was derived', () => expect(split.derived).toBe(true));

  describe('tax and insurance, which nobody states', () => {
    // PITI says in its own name what is in it. The loan is the computable
    // part, so escrow is the remainder — asking for it separately invited a
    // second answer to a question the payment had already answered.
    it('is whatever the loan does not explain', () =>
      expect(split.taxesInsurance).toBeCloseTo(3750 - pAndI, 6));

    it('ignores figures entered against the old separate fields', () => {
      const stated = splitPiti({ ...loan, monthlyPropertyTax: 450, monthlyInsurance: 180 });
      expect(stated.taxesInsurance).toBeCloseTo(split.taxesInsurance, 6);
      expect(stated.principal).toBeCloseTo(split.principal, 6);
    });

    it('is nothing at all where the payment is only the loan', () => {
      const exact = splitPiti({ ...loan, monthlyPITI: Math.round(pAndI) });
      expect(exact.taxesInsurance).toBeLessThan(1);
    });

    it('never lets the loan take more than the payment', () => {
      const small = splitPiti({ ...loan, monthlyPITI: 500 });
      expect(small.interest + small.principal).toBeLessThanOrEqual(500 + 1e-9);
      expect(small.taxesInsurance).toBe(0);
    });
  });
});

describe('when there is not enough to split on', () => {
  it('invents nothing without loan data', () => {
    const bare = splitPiti(settings());
    expect(bare.interest).toBe(0);
    expect(bare.principal).toBe(0);
    expect(bare.derived).toBe(false);
  });

  it('calls the whole payment tax and insurance without loan data', () =>
    expect(splitPiti(settings()).taxesInsurance).toBeCloseTo(3750, 2));

  it('splits a 0% loan, which is all principal and no interest', () => {
    const free = splitPiti(settings({
      loanBalance: 120_000, mortgageRate: 0, loanTermYears: 20,
    }));
    expect(free.derived).toBe(true);
    expect(free.interest).toBe(0);
    expect(free.principal).toBeCloseTo(120_000 / 240, 6);
    expect(free.taxesInsurance).toBeCloseTo(3750 - 120_000 / 240, 6);
  });

  it('returns nothing at all when there is no payment', () => {
    const none = splitPiti(settings({ monthlyPITI: 0 }));
    expect([none.interest, none.principal, none.taxesInsurance]).toEqual([0, 0, 0]);
  });
});

describe('an interest-only loan', () => {
  const io = splitPiti(settings({
    loanBalance: 320_000, mortgageRate: 6.75, loanTermYears: 27, loanStructure: 'interest_only',
  }));

  it('builds no equity', () => expect(io.principal).toBeCloseTo(0, 2));
  it('still sums back to the payment', () =>
    expect(io.interest + io.principal + io.taxesInsurance).toBeCloseTo(3750, 6));
});

describe('a payment too small for the loan behind it', () => {
  // A stale PITI against a current balance: interest alone would swallow it
  const stale = splitPiti(settings({
    monthlyPITI: 900, loanBalance: 320_000, mortgageRate: 6.75, loanTermYears: 27,
  }));

  it('caps interest at the payment', () => expect(stale.interest).toBeLessThanOrEqual(900));
  it('never reports negative principal', () => expect(stale.principal).toBeGreaterThanOrEqual(0));
  it('still sums back to the payment', () =>
    expect(stale.interest + stale.principal + stale.taxesInsurance).toBeCloseTo(900, 6));
});

/**
 * `balanceAfterMonths` replaced an amortisation worked inline on the forecast
 * page. These cases hold it to that page's own arithmetic across the parameter
 * space, so the extraction cannot have moved a single projected balance.
 */
describe('amortisation matches the forecast maths it replaced', () => {
  function previousForecastBalance(
    loanBalance: number, mortgageRate: number, loanTermYears: number,
    loanStructure: LoanStructure, yearsFromNow: number,
  ): number {
    const monthlyRate = mortgageRate / 100 / 12;
    const totalPayments = loanTermYears * 12;
    const hasEquityData = loanBalance > 0;
    let monthlyPayment = 0;
    if (hasEquityData && loanStructure !== 'interest_only' && totalPayments > 0) {
      if (monthlyRate > 0) {
        const factor = Math.pow(1 + monthlyRate, totalPayments);
        monthlyPayment = loanBalance * monthlyRate * factor / (factor - 1);
      } else monthlyPayment = loanBalance / totalPayments;
    }
    if (!hasEquityData) return 0;
    if (loanStructure === 'interest_only') return loanBalance;
    const months = yearsFromNow * 12;
    let balance: number;
    if (monthlyRate > 0 && monthlyPayment > 0) {
      const factor = Math.pow(1 + monthlyRate, months);
      balance = loanBalance * factor - monthlyPayment * (factor - 1) / monthlyRate;
    } else if (monthlyPayment > 0) balance = loanBalance - monthlyPayment * months;
    else balance = loanBalance;
    return Math.max(0, balance);
  }

  const cases = [320_000, 95_000, 750_000].flatMap(balance =>
    [0, 3.25, 6.75].flatMap(rate =>
      [10, 27, 30].flatMap(term =>
        (['fixed', 'arm', 'interest_only'] as LoanStructure[]).flatMap(structure =>
          [0, 1, 5, 10, 30].map(years => ({ balance, rate, term, structure, years })),
        ))));

  it(`matches across all ${cases.length} combinations of balance, rate, term, structure and horizon`, () => {
    for (const c of cases) {
      const want = previousForecastBalance(c.balance, c.rate, c.term, c.structure, c.years);
      const got = balanceAfterMonths(
        {
          loanBalance: c.balance, mortgageRate: c.rate,
          loanTermYears: c.term, loanStructure: c.structure,
        } as Settings,
        c.years * 12,
      );
      expect(got, `${JSON.stringify(c)}`).toBeCloseTo(want, 2);
    }
  });
});
