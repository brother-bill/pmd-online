import { waitOrSkip } from './retry-with-backoff';
import { isRecord } from '../../shared/lib/util/is-record';

/**
 * The loading screen's own downloads, retried with backoff (2026-10-28).
 *
 * Phaser retries a failed file at once, twice, which on an edge that is
 * failing buys two more failures in the same second. The preloader turns
 * that off and hands its failures here instead: each round waits its delay
 * (a Try again ends the wait early), queues the files that failed again, and
 * runs the loader; whatever still fails goes into the next round. What
 * fails every round is returned, and the boot goes on without it, as it
 * always did: each of these files has a fallback.
 *
 * No Phaser here, so a spec can drive it with a fake loader.
 */

export interface BootFile {
    readonly type: string;
    readonly key: string;
    readonly url: string;
}

export interface BootFileLoader {
    /** Queue one file again. */
    requeue(file: BootFile): void;
    /** Load what is queued; resolves when the loader completes. */
    run(): Promise<void>;
}

/**
 * `failed` is live: the loader's error handler keeps pushing into it, and
 * each round takes what is there. `onWaiting` hears a function that ends the
 * current wait, and `null` once the wait is over.
 */
export async function retryBootFiles(
    failed: BootFile[],
    loader: BootFileLoader,
    delaysMs: readonly number[],
    onWaiting?: (retryNow: (() => void) | null) => void,
): Promise<BootFile[]> {
    for (const delay of delaysMs) {
        if (failed.length === 0) break;
        const round = failed.splice(0);
        await waitOrSkip(delay, onWaiting);
        for (const file of round) loader.requeue(file);
        await loader.run();
    }
    return failed.splice(0);
}

/**
 * Whether a failed boot file's HTTP status says the file is not there
 * (404, 410), which no retry changes. Such a file is left out at once rather
 * than waited on for every round: a missing file is not a slow network.
 *
 * What made it matter (PMD-ONLINE-11, 2026-12-02): the UI blips' MP3s
 * answered 404 until the owner uploaded them, and retried, the five of them
 * held an iPhone's loading screen through all three rounds (1 + 3 + 9
 * seconds) for files that would never come. Every sound is one MP3 now, but
 * a file missing from the CDN still never holds the boot, and is never
 * retried. A timeout (status 0) or a 5xx is still retried: those are the
 * link.
 */
export function isMissingFile(status: number | null | undefined): boolean {
    return status === 404 || status === 410;
}

/** The slice of a queued Phaser file whose request settings this touches. */
export interface TimedFile {
    readonly xhrSettings: { timeout?: number };
}

/**
 * Give every queued file a request timeout of `ms`.
 *
 * It has to be per file. Setting the loader's own `xhr.timeout` does nothing:
 * Phaser builds each file its own XHR settings with `timeout: 0` already in
 * them, and `MergeXHRSettings` lets a file's defined value win over the
 * loader's. So a CDN request that hung held the loading screen for good
 * (seen 2026-10-28, a boot stuck at 21% on a degraded link while the
 * loader-wide timeout sat unused). A file already given a bound keeps it.
 */
export function capQueuedFileTimeouts(files: Iterable<TimedFile>, ms: number): void {
    for (const file of files) {
        if (!((file.xhrSettings.timeout ?? 0) > 0)) file.xhrSettings.timeout = ms;
    }
}

/**
 * The files a loader's queue holds, read without trusting its shape.
 *
 * Phaser 4's `LoaderPlugin.list` is a native `Set`, but a mid-scene batch
 * reads it at whatever moment the scene asks, and what sits there is not
 * always that: a `Phaser.Structs.Set` (an `entries` array, not iterable),
 * nothing at all, or a stand-in that only carries a `size`. Iterating any of
 * those threw "files is not iterable" before `load.start()` ran, which
 * replaced the loader's own error with this one (PR 2131). So an unknown
 * shape is an empty queue, and an entry without request settings is skipped:
 * capping is a bound on top of the load, never a reason for it to fail.
 */
export function queuedTimedFiles(list: unknown): TimedFile[] {
    if (list === null || typeof list !== 'object') return [];
    let entries: unknown[] = [];
    if (Symbol.iterator in list) entries = [...(list as Iterable<unknown>)];
    else if (Array.isArray((list as { entries?: unknown }).entries)) {
        entries = (list as { entries: unknown[] }).entries;
    }
    return entries.filter((file): file is TimedFile => isRecord(file) && isRecord(file['xhrSettings']));
}
