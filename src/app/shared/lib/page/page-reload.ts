import { InjectionToken } from '@angular/core';

/**
 * Reloads the page. A token rather than a bare `location.reload()`, because a
 * spec cannot reload jsdom and must be able to see THAT the page reloaded.
 *
 * Its own file, apart from the save-database recovery dialog that first
 * needed it, so a service (`SyncService`, adopting a save an admin reset) can
 * reload without importing a dialog that imports it back.
 */
export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
    providedIn: 'root',
    factory: () => () => window.location.reload(),
});
