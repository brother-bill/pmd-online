/**
 * An `AbortSignal` that aborts after `ms`, with a `DOMException` named
 * `TimeoutError` as its reason: `AbortSignal.timeout(ms)` wherever it exists.
 *
 * `AbortSignal.timeout` is Safari 16 and later, and every browser on iOS is
 * that WebKit, so Chrome on an iPhone still on iOS 15 has none. There it
 * threw "AbortSignal.timeout is not a function", and inside the save
 * database's Web Lock that was the save-failed screen for the whole game
 * (Sentry PMD-ONLINE 7880139790). Without it, this is an `AbortController`
 * and a timer that aborts it with the same reason, so a caller that tells a
 * timeout apart by `name === 'TimeoutError'` reads both the same way.
 *
 * Never call `AbortSignal.timeout` directly; `dungeon-loader.service.ts`
 * keeps its own controller because it also chains a caller's signal.
 */
export function timeoutSignal(ms: number): AbortSignal {
    const native = (AbortSignal as { timeout?: (ms: number) => AbortSignal }).timeout;
    if (typeof native === 'function') return native.call(AbortSignal, ms);
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), ms);
    return controller.signal;
}
