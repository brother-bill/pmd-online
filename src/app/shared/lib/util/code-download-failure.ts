/**
 * Is `error` a code file (a lazy chunk, or one it imports) that failed to
 * download? The browser throws a bare `TypeError` for it, so the message is
 * all there is to go by: Chromium's, Firefox's and Safari's, in that order.
 * Angular says it in its own words when the file was a `@defer` block's:
 * NG0750, a bare code in a production build, with the browser's error dropped.
 *
 * It is worth telling apart because the page may never get past it: Chromium
 * keeps a failed `import()` for the life of the page, and asking again fails
 * with no request sent (measured 2026-12-21). Only a reload fetches it again.
 */
export function isCodeDownloadFailure(error: unknown): boolean {
    return error instanceof Error && isCodeDownloadMessage(error.message);
}

/** The same, for a message on its own (an error reported as a string). */
export function isCodeDownloadMessage(message: string): boolean {
    return DOWNLOAD_FAILED.test(message);
}

const DOWNLOAD_FAILED =
    /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|\bNG0750\b/i;
