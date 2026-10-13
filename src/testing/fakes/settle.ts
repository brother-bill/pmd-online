/**
 * Let a component's async reads land, re-rendering after each: `passes`
 * rounds of one macrotask (which drains every microtask queued before it)
 * followed by `detectChanges()`.
 *
 * For work that is already RESOLVED and only needs turns of the event loop
 * to reach the view — a stubbed service's `async` answer, a chain of
 * `then`s. It is not a wait: a dynamic `import()`, a timer or a network
 * read takes as long as it takes, so await that thing's own promise (or the
 * signal it sets) instead of adding passes until a run goes green.
 *
 * Real timers only: under `vi.useFakeTimers()` the macrotask never fires.
 */
export async function settle(fixture: { detectChanges(): void }, passes = 4): Promise<void> {
    for (let pass = 0; pass < passes; pass++) {
        await new Promise(resolve => setTimeout(resolve, 0));
        fixture.detectChanges();
    }
}
