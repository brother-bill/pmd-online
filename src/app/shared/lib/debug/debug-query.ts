/**
 * Whether the page was opened with `?debug` — THE read of that flag.
 *
 * `?debug` is the explicit opt-in to the developer tools a player must never
 * meet: the dungeon-generator ESC dialog, the N/G floor skips, the P species
 * swap, the O offset-point overlay, the prototype sprite preload, district
 * collider markers, the F3 menu, the asset-base override. It is only the URL
 * half: a tool asks `DebugToolsService.canUseDebugTools()`
 * (`core/services/debug-tools`), which in a production build also wants a
 * signed-in admin. Read it bare only for what is not a tool (the asset-base
 * override and the sprite meter, both decided before anyone is signed in).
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
