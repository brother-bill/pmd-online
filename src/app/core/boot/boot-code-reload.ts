import { timeoutSignal } from '../../shared/lib/util/timeout-signal';
import { waitOrSkip } from './retry-with-backoff';

/**
 * Getting past a code file that did not download while the game was starting
 * (`main.ts`'s three imports and everything they import).
 *
 * Asking again on the same page is no use: Chromium keeps a failed
 * `import()` for the life of the page and answers the next one from memory,
 * with no request sent. Until 2026-12-23 `main.ts` retried that way, so one
 * dropped connection in the first second (a phone moving from Wi-Fi to
 * mobile data aborts every request in flight, `net::ERR_NETWORK_CHANGED`)
 * left the player on "Downloading the game…" until they pressed Reload.
 * It timed out one or two browser tests a night the same way.
 *
 * So each try is a reload of the page, which loses nothing: no part of the
 * game has started. What did download comes back from the browser's cache.
 *
 * Small, and importing only files that import nothing: `main.ts` is the
 * first script, and everything it imports downloads before anything runs.
 */

/** sessionStorage: how many tries this tab has used on a boot whose code did not download. */
export const BOOT_RELOADS_KEY = 'pmd-boot-code-reloads';

/** How long the server may take to answer before a try is given up. */
const REACH_TIMEOUT_MS = 10_000;

/** What the recovery needs of the page; `browserBootPage()` is the real one. */
export interface BootPage {
    /** Throws where the browser refuses storage. */
    storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
    /** Does the server answer for the page now? */
    reachable(): Promise<boolean>;
    /** `fresh`: without this browser's offline copy, which may be what lacks the file. */
    reload(fresh: boolean): void;
}

/** `beforeReload` puts back what this load took off the page (`returnBrowserAuthCallback`). */
export function browserBootPage(beforeReload: () => void, reloadFresh?: () => void): BootPage {
    return {
        storage: () => window.sessionStorage,
        reachable: () =>
            fetch(window.location.href, { method: 'HEAD', cache: 'no-store', signal: timeoutSignal(REACH_TIMEOUT_MS) }).then(
                response => response.ok,
                () => false,
            ),
        reload: fresh => {
            beforeReload();
            if (fresh && reloadFresh) reloadFresh();
            else window.location.reload();
        },
    };
}

/**
 * Wait `delaysMs[i]` before try `i + 1`, and reload once the server answers.
 * The tries are counted across the reloads they cause, so a file that never
 * comes ends in `gave-up` after the last delay instead of reloading for good.
 *
 * - The server is asked first: a reload with no connection would swap the
 *   game's own notice for the browser's error page.
 * - A browser that refuses storage could not count, so it gives up at once
 *   and the player gets the notice's Reload button.
 * - The first try is a plain reload: most failures are a connection that
 *   dropped for a moment. From the second on the offline copy goes first. A
 *   copy that lost a file, of a build the server no longer has, gives the
 *   same failure on every plain reload (a player, 2026-12-31: three hours on
 *   "Downloading the game…").
 * - `onWaiting` is handed a function that ends the wait now (the notice's
 *   Try again), and `null` once the wait is over.
 */
export async function reloadForMissingCode(
    delaysMs: readonly number[],
    page: BootPage,
    onWaiting?: (retryNow: (() => void) | null) => void,
): Promise<'reloading' | 'gave-up'> {
    for (let tried = triesUsed(page); tried < delaysMs.length; tried++) {
        await waitOrSkip(delaysMs[tried], onWaiting);
        if (!noteTries(page, tried + 1)) return 'gave-up';
        if (await page.reachable()) {
            page.reload(tried > 0);
            return 'reloading';
        }
    }
    // The player's own Reload starts a fresh count.
    forgetBootReloads(page);
    return 'gave-up';
}

/** The code arrived: the next boot in this tab starts a fresh count. */
export function forgetBootReloads(page: BootPage): void {
    try {
        page.storage().removeItem(BOOT_RELOADS_KEY);
    } catch {
        // No storage, so there was no count to forget.
    }
}

function triesUsed(page: BootPage): number {
    try {
        const used = Number(page.storage().getItem(BOOT_RELOADS_KEY));
        return Number.isInteger(used) && used > 0 ? used : 0;
    } catch {
        return 0;
    }
}

function noteTries(page: BootPage, used: number): boolean {
    try {
        page.storage().setItem(BOOT_RELOADS_KEY, String(used));
        return true;
    } catch {
        return false;
    }
}
