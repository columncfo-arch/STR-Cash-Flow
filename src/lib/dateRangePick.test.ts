import { describe, expect, it } from 'vitest';
import {
  EMPTY_RANGE, dayRole, monthOf, nightsIn, pickDate, shiftMonth,
} from '@/lib/dateRangePick';

describe('pickDate', () => {
  it('starts a stay on the first click', () => {
    expect(pickDate(EMPTY_RANGE, '2026-03-04')).toEqual({ from: '2026-03-04', to: '' });
  });

  it('closes it on a later day', () => {
    expect(pickDate({ from: '2026-03-04', to: '' }, '2026-03-07'))
      .toEqual({ from: '2026-03-04', to: '2026-03-07' });
  });

  it('moves the check-in when the second click is earlier', () => {
    expect(pickDate({ from: '2026-03-07', to: '' }, '2026-03-04'))
      .toEqual({ from: '2026-03-04', to: '' });
  });

  it('refuses to close a stay of no nights', () => {
    expect(pickDate({ from: '2026-03-04', to: '' }, '2026-03-04'))
      .toEqual({ from: '2026-03-04', to: '' });
  });

  it('starts over once a whole stay is picked', () => {
    expect(pickDate({ from: '2026-03-04', to: '2026-03-07' }, '2026-03-20'))
      .toEqual({ from: '2026-03-20', to: '' });
  });

  it('crosses a month, and a year, without trouble', () => {
    expect(pickDate({ from: '2026-12-29', to: '' }, '2027-01-02'))
      .toEqual({ from: '2026-12-29', to: '2027-01-02' });
  });
});

describe('nightsIn', () => {
  it('counts the nights, not the days', () => {
    expect(nightsIn({ from: '2026-03-04', to: '2026-03-07' })).toBe(3);
  });

  it('counts across a month end', () => {
    expect(nightsIn({ from: '2026-01-30', to: '2026-02-02' })).toBe(3);
  });

  it('counts across a leap day', () => {
    expect(nightsIn({ from: '2028-02-27', to: '2028-03-01' })).toBe(3);
  });

  it('is nothing while the stay is half picked', () => {
    expect(nightsIn({ from: '2026-03-04', to: '' })).toBe(0);
    expect(nightsIn(EMPTY_RANGE)).toBe(0);
  });
});

describe('dayRole', () => {
  const range = { from: '2026-03-04', to: '2026-03-07' };

  it('marks both ends and the nights between them', () => {
    expect(dayRole('2026-03-04', range)).toBe('start');
    expect(dayRole('2026-03-07', range)).toBe('end');
    expect(dayRole('2026-03-05', range)).toBe('between');
    expect(dayRole('2026-03-03', range)).toBeNull();
    expect(dayRole('2026-03-08', range)).toBeNull();
  });

  it('previews the stay under the cursor before the second click', () => {
    const half = { from: '2026-03-04', to: '' };
    expect(dayRole('2026-03-05', half, '2026-03-07')).toBe('between');
    expect(dayRole('2026-03-07', half, '2026-03-07')).toBe('end');
  });

  it('previews nothing when the cursor is behind the check-in', () => {
    const half = { from: '2026-03-04', to: '' };
    expect(dayRole('2026-03-02', half, '2026-03-01')).toBeNull();
    expect(dayRole('2026-03-04', half, '2026-03-01')).toBe('start');
  });

  it('marks nothing at all before anything is picked', () => {
    expect(dayRole('2026-03-04', EMPTY_RANGE, '2026-03-04')).toBeNull();
  });
});

describe('shiftMonth', () => {
  it('moves within a year', () => {
    expect(shiftMonth('2026-03', 1)).toBe('2026-04');
    expect(shiftMonth('2026-03', -1)).toBe('2026-02');
  });

  it('crosses the year in both directions', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });

  it('moves more than a year', () => {
    expect(shiftMonth('2026-05', 14)).toBe('2027-07');
    expect(shiftMonth('2026-05', -17)).toBe('2024-12');
  });
});

describe('monthOf', () => {
  it('is the date’s own month', () => {
    expect(monthOf('2026-03-04')).toBe('2026-03');
  });
});
