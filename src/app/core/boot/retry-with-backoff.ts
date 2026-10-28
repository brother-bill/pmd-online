/**
 * Wait `ms`, unless whoever hears `onWaiting` ends it sooner: it is handed a
 * function that ends the wait now (a player's Try again), and `null` once
 * the wait is over either way.
 */
export function waitOrSkip(ms: number, onWaiting?: (retryNow: (() => void) | null) => void): Promise<void> {
    return new Promise<void>(resolve => {
        let waiting = true;
        const timer = setTimeout(done, ms);
        function done() {
            if (!waiting) return;
            waiting = false;
            clearTimeout(timer);
            onWaiting?.(null);
            resolve();
        }
        onWaiting?.(done);
    });
}

/**
 * Run `attempt` until it resolves, waiting `delaysMs[i]` (or less, see
 * `waitOrSkip`) before retry `i + 1`, and rethrow the last error once the
 * delays run out.
 *
 * `main.ts` uses it for the app's three chunks: a chunk that failed to
 * download on a degraded edge gets three more tries over ~13s before the
 * notice offers Reload.
 *
 * Small and import-free on purpose: `main.ts` is the first script, and
 * everything it imports is downloaded before anything else can run.
 */
export async function retryWithBackoff<T>(
    attempt: () => Promise<T>,
    delaysMs: readonly number[],
    onWaiting?: (retryNow: (() => void) | null) => void,
): Promise<T> {
    for (let index = 0; ; index++) {
        try {
            return await attempt();
        } catch (error) {
            if (index >= delaysMs.length) throw error;
            await waitOrSkip(delaysMs[index], onWaiting);
        }
    }
}
