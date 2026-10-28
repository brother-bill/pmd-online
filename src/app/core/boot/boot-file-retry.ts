import { waitOrSkip } from './retry-with-backoff';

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
