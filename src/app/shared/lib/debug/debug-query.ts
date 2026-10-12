/**
 * Whether the page was opened with `?debug` — THE read of that flag.
 *
 * `?debug` is the explicit opt-in to the developer tools a player must never
 * meet: the dungeon-generator ESC dialog, the N/G floor skips, the P species
 * swap, the O offset-point overlay, the prototype sprite preload, district
 * collider markers, the asset-base override. Each caller combines it with
 * its own other gates (`isDevMode()`, `environment.debugHooks`) where it has
 * any; this only answers the URL half, so a gate can never be widened by
 * copying the wrong expression.
 *
 * `search` defaults to the live `window.location.search` (empty when there
 * is no window, e.g. a worker or a pure spec), and is read on every call:
 * callers that need the value frozen take it once, at construction.
 */
export function debugQuery(search: string = currentSearch()): boolean {
    return new URLSearchParams(search).has('debug');
}

function currentSearch(): string {
    return typeof window === 'undefined' ? '' : window.location.search;
}
