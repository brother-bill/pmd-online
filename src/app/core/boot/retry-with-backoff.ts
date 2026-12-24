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
