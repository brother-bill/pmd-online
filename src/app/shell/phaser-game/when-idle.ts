/**
 * Run `task` once the browser is idle, and at the latest after `timeoutMs`:
 * `requestIdleCallback` with its `timeout` option where the browser has it,
 * a plain timer where it does not (Safari). Returns a cancel, safe to call
 * after the task ran.
 */
export function whenIdle(task: () => void, timeoutMs: number, host: IdleHost = globalThis as IdleHost): () => void {
    if (typeof host.requestIdleCallback === 'function') {
        const handle = host.requestIdleCallback(() => task(), { timeout: timeoutMs });
        return () => host.cancelIdleCallback?.(handle);
    }
    const handle = host.setTimeout(task, timeoutMs);
    return () => host.clearTimeout(handle);
}

/** The window members `whenIdle` reads: a spec hands in its own. */
export interface IdleHost {
    requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
    setTimeout(callback: () => void, ms: number): ReturnType<typeof setTimeout>;
    clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}
