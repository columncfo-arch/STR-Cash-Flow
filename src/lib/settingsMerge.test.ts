import { describe, expect, it } from 'vitest';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_PROPERTY_ID, loadSettings, saveSettings } from '@/lib/storage';
import type { Settings } from '@/types';

/**
 * Saving part of the settings must not erase the rest.
 *
 * Every page that writes settings sends its own snapshot of the whole object,
 * taken when that page loaded. While the route replaced wholesale, the oldest
 * snapshot open won: set an annual target on the dashboard, then save anything
 * at all from a page that had loaded before it, and the target was gone — not
 * overwritten with something wrong, but missing from the payload and so
 * dropped. Reported as a long-term lease deleting the short-term plan.
 *
 * This exercises the round trip the route now performs: load what is stored,
 * merge the body over it, save that.
 */

const scopeFor = (userId: string) => ({ userId, propertyId: DEFAULT_PROPERTY_ID });

async function seed(userId: string, settings: Partial<Settings>) {
  const dir = path.join(process.env.STR_DATA_DIR!, userId, 'properties', DEFAULT_PROPERTY_ID);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'settings.json'), JSON.stringify(settings, null, 2));
}

/** What PUT /api/settings does with a body. */
async function put(userId: string, body: Partial<Settings>) {
  const scope = scopeFor(userId);
  const current = await loadSettings(scope);
  await saveSettings(scope, { ...current, ...body });
  return loadSettings(scope);
}

const PLAN = { '2026': { revenue: 70_000 }, '2025': { monthlyRevenue: [1, 2, 3] } };

describe('saving one page’s settings', () => {
  it('keeps a plan the payload never mentioned', async () => {
    await seed('merge-a', { forecastOverrides: PLAN, monthlyPITI: 4050 });
    const after = await put('merge-a', { cleaningFeePerBooking: 110 } as Partial<Settings>);
    expect(after.forecastOverrides).toEqual(PLAN);
    expect(after.cleaningFeePerBooking).toBe(110);
  });

  it('keeps every other field too', async () => {
    await seed('merge-b', { forecastOverrides: PLAN, monthlyPITI: 4050, propertyValue: 710_000 });
    const after = await put('merge-b', { propertyName: 'Surf Dr' } as Partial<Settings>);
    expect(after.monthlyPITI).toBe(4050);
    expect(after.propertyValue).toBe(710_000);
  });

  it('still applies what the payload does mention', async () => {
    await seed('merge-c', { monthlyPITI: 4050 });
    expect((await put('merge-c', { monthlyPITI: 4293 } as Partial<Settings>)).monthlyPITI)
      .toBe(4293);
  });

  /**
   * The map replaces as a unit, which is what clearing one year relies on: the
   * page sends the whole map without that year, and it has to go.
   */
  it('lets a year be cleared by sending the map without it', async () => {
    await seed('merge-d', { forecastOverrides: PLAN });
    const after = await put('merge-d', {
      forecastOverrides: { '2026': { revenue: 70_000 } },
    } as Partial<Settings>);
    expect(after.forecastOverrides['2025']).toBeUndefined();
    expect(after.forecastOverrides['2026']).toEqual({ revenue: 70_000 });
  });

  it('changes nothing at all on an empty body', async () => {
    await seed('merge-e', { forecastOverrides: PLAN, monthlyPITI: 4050 });
    const after = await put('merge-e', {});
    expect(after.forecastOverrides).toEqual(PLAN);
    expect(after.monthlyPITI).toBe(4050);
  });
});
