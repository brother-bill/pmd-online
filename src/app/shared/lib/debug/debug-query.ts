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

/**
 * Whether the page was opened with `?dev` — THE read of that flag.
 *
 * `?dev` is narrower than `?debug`: it opens the developer SETTINGS (rows in
 * Settings that preview work the owner has not made the default, such as the
 * native-density square, doc 42 §13) without the dungeon hotkeys, collider
 * markers or F3 menu that `?debug` brings. Like `?debug` it is only the URL
 * half; `DebugToolsService.canUseDevSettings()` adds the admin half.
 */
export function devQuery(search: string = currentSearch()): boolean {
    return new URLSearchParams(search).has('dev');
}
