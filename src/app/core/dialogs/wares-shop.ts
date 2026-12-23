import type { DialogRef } from '@angular/cdk/dialog';
import { InjectionToken } from '@angular/core';

/**
 * Opens Sudowoodo's walk-in shop (`features/town`, `provideWaresShop`), or
 * answers null where there is none. A token and not a dialog key: a key's
 * component is part of the boot, and this one is large and fetched when it is
 * first asked for.
 */
export const WARES_SHOP = new InjectionToken<() => Promise<Pick<DialogRef<unknown>, 'closed'> | null>>('WARES_SHOP', {
    providedIn: 'root',
    factory: () => () => Promise.resolve(null),
});
