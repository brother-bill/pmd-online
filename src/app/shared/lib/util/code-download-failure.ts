/**
 * Is `error` a code file (a lazy chunk, or one it imports) that failed to
 * download? The browser throws a bare `TypeError` for it, so the message is
 * all there is to go by: Chromium's, Firefox's and Safari's, in that order.
 *
 * It is worth telling apart because the page may never get past it: Chromium
 * keeps a failed `import()` for the life of the page, and asking again fails
 * with no request sent (measured 2026-12-21). Only a reload fetches it again.
 */
export function isCodeDownloadFailure(error: unknown): boolean {
    return error instanceof Error && DOWNLOAD_FAILED.test(error.message);
}

const DOWNLOAD_FAILED =
    /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i;
