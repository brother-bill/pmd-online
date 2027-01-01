/**
 * The boot watchdog's one decision, with no DOM and no clock (2026-10-28).
 *
 * On 2026-10-27/28 an edge in front of the game took 5-20s per file, or
 * never answered, for about twenty hours. The loading screen waited for all
 * of it without a word, and a player could not tell a slow link from a dead
 * server, or the game from the network. So the boot is now watched from the
 * first byte to the title screen, in two halves that share these rules:
 *
 * - `index.html`'s inline fallback, until Angular is up. It is the only thing
 *   on screen while the scripts and the language pack download, which is
 *   exactly what was slow, and it carries its own copy of the numbers.
 * - `BootWatchService` and `BootNoticeComponent` from then on, which hear the
 *   loading screen's steps (`BootSequence`) and can retry what failed.
 *
 * Neither ever blocks or takes focus: the boot carries on underneath.
 */

/**
 * `quiet`: nothing to say yet. `slow`: "Still loading. This can take a
 * little longer after an update.", with the step and its progress. `stuck`: the same,
 * plus Try again / Reload. `done`: the boot finished, nothing more to say.
 */
export type BootWatchPhase = 'quiet' | 'slow' | 'stuck' | 'done';

/**
 * Gaps before each retry of the app's chunks in `main.ts`:
 * `BALANCE.bootWatch.retryDelaysMs`, copied because importing the balance
 * file there would put all of it in the first script. `boot-watch.spec.ts`
 * holds the copy equal, and `index.html`'s fallback numbers to BALANCE too.
 */
export const CHUNK_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000, 9_000];

export interface BootWatchTimes {
    readonly slowAfterMs: number;
    readonly stuckAfterMs: number;
}

export interface BootWatchClock {
    /** Milliseconds since navigation start. */
    readonly elapsedMs: number;
    /**
     * Milliseconds since the player last pressed Try again, or since
     * navigation start when they have not. A retry buys the boot another
     * full wait before the buttons come back; the "slow" line stays up,
     * because the boot is no faster for having been retried.
     */
    readonly sinceRetryMs: number;
    readonly done: boolean;
    /** A step gave up for good: offer the buttons now, whatever the clock says. */
    readonly failed?: boolean;
}

export function bootWatchPhase(clock: BootWatchClock, times: BootWatchTimes): BootWatchPhase {
    if (clock.done) return 'done';
    if (clock.failed) return 'stuck';
    if (clock.elapsedMs >= times.stuckAfterMs && clock.sinceRetryMs >= times.stuckAfterMs) return 'stuck';
    if (clock.elapsedMs >= times.slowAfterMs) return 'slow';
    return 'quiet';
}

/** A boot fraction as the whole percent the notice shows, never 100 before the end. */
export function bootPercent(progress: number): number {
    if (!Number.isFinite(progress) || progress <= 0) return 0;
    return Math.min(99, Math.floor(progress * 100));
}

/**
 * What `index.html`'s inline fallback hands the app (`window.__pmdBoot`).
 * It shows the notice until `handOver()`, which removes it and stops its
 * clock. `main.ts` names the step and registers a pending chunk retry.
 */
export interface InlineBootFallback {
    /** The fallback's own step names (`boot_notice.step_*`, without the prefix). */
    step(name: 'step_download' | 'step_start'): void;
    /** A retry is waiting on its backoff; Try again runs it now. `null` clears it. */
    retryWith(run: (() => void) | null): void;
    /** Nothing more will load: show Reload at once. */
    fail(): void;
    /**
     * Reload without this browser's offline copy (the service worker and its
     * caches; saves are not in them), while the server answers. The copy
     * may be what lacks the file. Absent on a page older than this.
     */
    reloadFresh?(): void;
    /** Angular is up: remove the fallback and stop its timers. */
    handOver(): void;
}

/** The fallback, if `index.html` installed one (not in unit specs, not on other shells). */
export function inlineBootFallback(): InlineBootFallback | null {
    if (typeof window === 'undefined') return null;
    const boot = (window as { __pmdBoot?: InlineBootFallback }).__pmdBoot;
    return boot && typeof boot.handOver === 'function' ? boot : null;
}

/**
 * The host a boot request went to, as the notice names it: `assets.tahatime.com`
 * for a CDN file, the page's own host for a relative URL. Null for anything
 * that is not an http(s) request (a `data:` or `blob:` URL never crossed a
 * network) or does not parse.
 *
 * Discord, 2026-12-05: a player whose loading screen sat at 20% could not
 * tell which server it was waiting on, so neither could we. A named host is
 * something they can check, or tell us.
 */
export function requestHost(url: string, base?: string): string | null {
    try {
        const parsed = new URL(url, base ?? (typeof location === 'undefined' ? undefined : location.href));
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.host : null;
    } catch {
        return null;
    }
}
