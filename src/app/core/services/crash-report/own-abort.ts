/**
 * A request somebody called off, reaching the window as a rejection nobody
 * caught (Sentry PMD-ONLINE-X, 14 events by 2026-12-25). The stack named
 * ngx-utils' `ApiAvailabilityService` (`setAvailable` → `clearRetry`), which
 * drops its health probe the moment another request proves the API is up.
 * That service catches its own probe's rejection; what does not is a script
 * that wrapped `window.fetch` and followed the promise on its own (an
 * extension's, measured in Chromium), and the reason it rejects with keeps
 * the stack of OUR `abort()`. So it reads as the game's.
 *
 * Only Chromium's words for `AbortController.abort()` with no reason given:
 * nothing but a deliberate abort says them. Firefox's and Safari's ("The
 * operation was aborted.") are also what an aborted IndexedDB transaction
 * says, which is worth hearing about.
 */
export function isOwnAbort(error: unknown): boolean {
    const abort = error as { name?: unknown; message?: unknown } | null | undefined;
    return abort?.name === 'AbortError' && abort.message === 'signal is aborted without reason';
}
