import { NextResponse } from 'next/server';
import { loadSettings, saveSettings, saveAccount } from '@/lib/storage';
import { requireScope, unauthorized, AuthError } from '@/lib/auth';
import { Settings } from '@/types';

/**
 * A property's settings.
 *
 * The name lives on the property itself, where the switcher and the portfolio
 * read it, and is overlaid here so the two can never drift apart — renaming on
 * the Settings page and renaming in the switcher are the same act.
 */
export async function GET(req: Request) {
  try {
    // `?property=` is honoured here as it is on PUT, so a page can read one
    // unit's settings without first making it the one the whole app is on.
    const { account, scope } = await requireScope(req);
    const settings = await loadSettings(scope);
    const property = account.properties.find(p => p.id === scope.propertyId);
    return NextResponse.json({
      ...settings,
      propertyName: property?.name ?? settings.propertyName,
      currency: account.currency ?? settings.currency,
    });
  } catch (err) {
    if (err instanceof AuthError) return unauthorized();
    console.error('Settings GET error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const { userId, account, scope } = await requireScope(req);
    const body: Partial<Settings> = await req.json();

    // Merged over what is stored, not written in its place.
    //
    // Every page that saves settings sends its own snapshot of the whole
    // object, taken when that page loaded. Replacing wholesale means the
    // oldest snapshot open wins: set an annual target on the dashboard, then
    // save anything at all on a Settings page that loaded before it, and the
    // target is gone -- not overwritten with something wrong, but absent from
    // the payload and so erased. Nothing warns, because a save that drops a
    // field it never knew about looks exactly like a save.
    //
    // Shallow is enough and is what the callers expect: a page clearing one
    // year from forecastOverrides sends the whole map without it, and that map
    // replaces the stored one as a unit.
    const current = await loadSettings(scope);
    await saveSettings(scope, { ...current, ...body });

    // Carry a rename, and the currency, back to where they are authoritative
    const name = body.propertyName?.trim();
    const property = account.properties.find(p => p.id === scope.propertyId);
    const renamed = Boolean(name && property && name !== property.name);
    const currencyChanged = Boolean(body.currency && body.currency !== account.currency);
    if (renamed || currencyChanged) {
      await saveAccount(userId, {
        ...account,
        currency: body.currency || account.currency,
        properties: account.properties.map(p =>
          p.id === scope.propertyId && name ? { ...p, name } : p,
        ),
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return unauthorized();
    console.error('Settings PUT error:', err);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
