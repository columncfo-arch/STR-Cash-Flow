import { describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildAnnualStatement } from '@/lib/statement';
import { DEFAULT_PROPERTY_ID } from '@/lib/storage';
import type { Booking } from '@/types';

/**
 * Does a December booking reach the year's gross?
 *
 * Reported as "I added bookings to December and the total never moved", which
 * has two candidate explanations: the annual statement drops the month, or the
 * figure on screen is year-to-date and December is legitimately outside it.
 * These pin the statement layer so the question reduces to the other one.
 */

const booking = (id: string, checkIn: string, nights: number, income: number): Booking => ({
  id, sourceId: 'hostex', platform: 'airbnb', uid: id, summary: `Airbnb - ${id}`,
  checkIn,
  checkOut: '',
  nights, income, createdAt: '', updatedAt: '',
} as Booking);

async function seed(userId: string, bookings: Booking[]) {
  const dir = path.join(process.env.STR_DATA_DIR!, userId, 'properties', DEFAULT_PROPERTY_ID);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'bookings.json'), JSON.stringify(bookings, null, 2));
  await writeFile(path.join(dir, 'settings.json'), JSON.stringify({ monthlyPITI: 0 }, null, 2));
}

describe('a December booking in the annual statement', () => {
  const EARLIER = [
    booking('jan', '2026-01-10', 3, 1000),
    booking('jun', '2026-06-10', 3, 2000),
    booking('nov', '2026-11-10', 3, 3000),
  ];
  const DECEMBER = booking('dec', '2026-12-10', 3, 5000);

  it('reaches the year’s gross revenue', async () => {
    const userId = 'dec-test-a';
    await seed(userId, [...EARLIER, DECEMBER]);
    const { statement } = await buildAnnualStatement(
      { userId, propertyId: DEFAULT_PROPERTY_ID }, 2026,
    );
    expect(statement.grossRevenue).toBe(11_000);
  });

  it('raises the gross by exactly what was added', async () => {
    const before = await buildAnnualStatement(
      await seed('dec-before', EARLIER).then(() => ({ userId: 'dec-before', propertyId: DEFAULT_PROPERTY_ID })),
      2026,
    );
    const after = await buildAnnualStatement(
      await seed('dec-after', [...EARLIER, DECEMBER]).then(() => ({ userId: 'dec-after', propertyId: DEFAULT_PROPERTY_ID })),
      2026,
    );
    expect(after.statement.grossRevenue - before.statement.grossRevenue).toBe(5000);
  });

  it('lands in December’s own month rather than another', async () => {
    const userId = 'dec-test-c';
    await seed(userId, [...EARLIER, DECEMBER]);
    const { statement } = await buildAnnualStatement(
      { userId, propertyId: DEFAULT_PROPERTY_ID }, 2026,
    );
    expect(statement.months[11].grossRevenue).toBe(5000);
    expect(statement.months[11].month).toBe(12);
  });

  // The year has to equal the twelve months it is made of, or one of the two
  // figures on screen is lying
  it('keeps the year equal to the sum of its months', async () => {
    const userId = 'dec-test-d';
    await seed(userId, [...EARLIER, DECEMBER]);
    const { statement } = await buildAnnualStatement(
      { userId, propertyId: DEFAULT_PROPERTY_ID }, 2026,
    );
    const summed = statement.months.reduce((t, m) => t + m.grossRevenue, 0);
    expect(summed).toBe(statement.grossRevenue);
  });

  it('offers 2026 in the year picker on the strength of it', async () => {
    const userId = 'dec-test-e';
    await seed(userId, [DECEMBER]);
    const { years } = await buildAnnualStatement(
      { userId, propertyId: DEFAULT_PROPERTY_ID }, 2026,
    );
    expect(years).toContain(2026);
  });
});
