/**
 * Whether the page was opened with the developer flag, THE read of it.
 *
 * `?dev` is the flag. `?debug` is an alias that means exactly the same thing
 * (owner 2026-11-14: one flag, so e2e specs, docs and old bookmarks that say
 * `?debug` keep working). Either opens the Dev tools hub
 * (`DebugToolsService.canUseDevTools()`, `features/dev-tools/services`), which
 * in a production build also wants a signed-in admin. Opening the flag
 * switches no noisy tool on: overlays and hotkeys are toggles in the hub,
 * off by default.
 *
 * Read it bare only for what is not a tool and is decided before anyone is
 * signed in: the asset-base override and the sprite load meter.
 *
 * `search` defaults to the live `window.location.search` (empty when there
 * is no window, e.g. a worker or a pure spec), and is read on every call:
 * callers that need the value frozen take it once, at construction.
 */
export function devFlag(search: string = currentSearch()): boolean {
    const params = new URLSearchParams(search);
    return DEV_FLAG_PARAMS.some(param => params.has(param));
}

/** The flag and its alias, in that order. */
export const DEV_FLAG_PARAMS = ['dev', 'debug'] as const;

function currentSearch(): string {
    return typeof window === 'undefined' ? '' : window.location.search;
}
